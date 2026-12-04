import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {Transform,Readable} from 'node:stream';
import {createGunzip} from 'node:zlib';
import {pipeline} from 'node:stream/promises';
import {idleWatchdog} from './transfer-control.mjs';

const trustedHosts=new Set(['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com']);
const delay=(ms,signal)=>new Promise((resolve,reject)=>{
  if(signal.aborted)return reject(signal.reason);
  const abort=()=>{clearTimeout(timer);reject(signal.reason);};
  const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);
  signal.addEventListener('abort',abort,{once:true});
});
function trustedUrl(value){
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.port||!trustedHosts.has(url.hostname))
    throw new Error('组件下载地址未通过安全检查。');
  return url.href;
}
function bounded(limit,onChunk=()=>{}){
  let size=0;
  return new Transform({transform(chunk,_encoding,callback){
    size+=chunk.length;
    if(size>limit)return callback(new Error('组件数据超过清单限定大小，安装已停止。'));
    onChunk(chunk,size);callback(null,chunk);
  }});
}
export async function fileHash(file){
  const hash=createHash('sha256');
  for await(const chunk of fs.createReadStream(file))hash.update(chunk);
  return hash.digest('hex');
}
async function verified(file,size,digest){
  try{const stat=await fsp.lstat(file);return stat.isFile()&&!stat.isSymbolicLink()&&stat.size===size&&await fileHash(file)===digest;}
  catch{return false;}
}
export class Components {
  constructor(base,recovery,installed,catalog,{githubRepository='',releaseTag=''}={}){
    this.base=base;this.recovery=recovery;this.installed=installed;this.catalog=catalog;
    this.githubRepository=githubRepository;this.releaseTag=releaseTag;
    this.repairing=null;this.progress=null;this.abort=null;
    const files=catalog.files;
    if(typeof catalog.version!=='string'||!/^[A-Za-z0-9][\w.-]{0,127}$/.test(catalog.version)||!Array.isArray(files)||!files.length||files.length>50||
      new Set(files.map(item=>item.name.toLowerCase())).size!==files.length||
      files.some(item=>!/^[\w-][\w.-]*\.(exe|dll)$/i.test(item.name)||
        !Number.isSafeInteger(item.size)||item.size<1||item.size>512*1024*1024||
        !Number.isSafeInteger(item.packedSize)||item.packedSize<1||item.packedSize>512*1024*1024||
        !/^[a-f0-9]{64}$/.test(item.sha256)||!/^[a-f0-9]{64}$/.test(item.packedSha256)))
      throw new Error('组件清单无效');
    let marker;try{marker=JSON.parse(fs.readFileSync(path.join(installed,'.nuvylen-components.json'),'utf8'));}catch{}
    this.directory=marker?.version===catalog.version?installed:base;
    this.assetPrefix=`Nuvylen-components-${catalog.version.slice(0,12)}-`;
  }
  get downloadConfigured(){return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(this.githubRepository)&&/^[\w.-]+$/.test(this.releaseTag);}
  async issues(directory=this.directory){
    const bad=[];
    for(const item of this.catalog.files)if(!await verified(path.join(directory,item.name),item.size,item.sha256))bad.push(item);
    return bad;
  }
  async status(){
    let bad=await this.issues();
    // An incomplete user-installed copy must not hide healthy bundled files.
    // Both locations are accepted only after checking the full pinned catalog.
    if(bad.length){
      const other=this.directory===this.base?this.installed:this.base;
      const alternative=await this.issues(other);
      if(!alternative.length){
        this.directory=other;bad=[];
      }
    }
    return {complete:bad.length===0,total:this.catalog.files.length,missing:bad.length,repairing:Boolean(this.repairing),downloadConfigured:this.downloadConfigured};
  }
  repair(systemSession,onProgress=()=>{},options={}){
    if(this.repairing)return this.repairing;
    this.abort=new AbortController();
    let lastProgress=0;
    this.repairing=this.restore(systemSession,value=>{
      this.progress=value;
      const now=Date.now();
      if(now-lastProgress>=100||value.percent===0||value.percent>=99){lastProgress=now;onProgress(value);}
    },this.abort.signal,options.recovery||this.recovery,Boolean(options.recovery))
      .finally(()=>{this.repairing=null;this.progress=null;this.abort=null;});
    return this.repairing;
  }
  cancel(){this.abort?.abort(new Error('组件安装已取消。'));}
  releaseAssets(){
    if(!this.downloadConfigured)throw new Error('当前为本地测试版，尚未配置在线发布地址。请选择发布者提供的本地组件文件夹。');
    // Names and release tag are already pinned by the shipped, hash-reviewed
    // catalog. Fetch the assets directly so first use needs no anonymous REST
    // quota, account, token, or mutable "latest" release metadata.
    const base=`https://github.com/${this.githubRepository}/releases/download/${encodeURIComponent(this.releaseTag)}/`;
    return new Map(this.catalog.files.map(item=>[item.name,trustedUrl(base+encodeURIComponent(`${this.assetPrefix}${item.name}.gz`))]));
  }
  async downloadPacked(url,target,item,systemSession,onReceived,signal){
    let lastError;
    const partial=target+'.partial';
    for(let attempt=0;attempt<3;attempt++){
      signal.throwIfAborted();
      let offset=0;
      try{
        const stat=await fsp.lstat(partial);
        if(!stat.isFile()||stat.isSymbolicLink())throw new Error('组件缓存路径无效。');
        if(stat.size<=item.packedSize)offset=stat.size;
        else await fsp.rm(partial);
      }catch(error){if(error.code!=='ENOENT')throw error;}
      if(offset===item.packedSize){
        if(await verified(partial,item.packedSize,item.packedSha256)){
          await fsp.rename(partial,target);onReceived(offset);return;
        }
        await fsp.rm(partial);offset=0;
      }
      onReceived(offset);
      // Slow connections may take more than ten minutes while still making
      // progress. Only time with no data counts toward this deadline.
      const idle=idleWatchdog(30,[signal]);
      try{
        const headers={'User-Agent':'Nuvylen','Accept-Encoding':'identity'};
        if(offset)headers.Range=`bytes=${offset}-`;
        const response=await systemSession.fetch(trustedUrl(url),{headers,credentials:'omit',cache:'no-store',signal:idle.signal});
        if(response.url)trustedUrl(response.url);
        idle.reset();
        if(response.status===416){
          await response.body?.cancel();await fsp.rm(partial,{force:true});onReceived(0);
          throw new Error('组件续传范围已失效，将重新获取当前组件。');
        }
        if(!response.ok||!response.body){
          await response.body?.cancel();
          const missing=[404,410].includes(response.status);
          const denied=[401,403,429].includes(response.status);
          const text=missing?`当前版本的运行组件尚未公开，或发布页缺少组件（HTTP ${response.status}）。请使用发布者提供的组件包，通过“从本地安装”继续。`:
            denied?`组件下载服务拒绝访问（HTTP ${response.status}）。请稍后重试，或使用“从本地安装”。`:`组件下载失败（HTTP ${response.status}）。`;
          const error=new Error(text);
          error.retryable=!(missing||denied||response.status===400);
          throw error;
        }
        if(response.status===206){
          const range=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range')||'');
          if(!range||Number(range[1])!==offset||Number(range[2])!==item.packedSize-1||Number(range[3])!==item.packedSize){
            await response.body.cancel();await fsp.rm(partial,{force:true});onReceived(0);
            throw new Error('组件续传响应与清单不一致，已停止拼接。');
          }
        }else if(response.status===200){
          // Servers may ignore Range. Restart this asset rather than appending
          // a complete response to an old prefix.
          offset=0;onReceived(0);
        }else{
          await response.body.cancel();throw new Error(`组件下载响应无效（HTTP ${response.status}）。`);
        }
        const header=response.headers.get('content-length');
        if(header&&Number(header)!==item.packedSize-offset){await response.body.cancel();throw new Error('组件长度与清单不一致。');}
        const meter=bounded(item.packedSize-offset,(_chunk,received)=>{
          idle.reset();onReceived(offset+received);
        });
        await pipeline(Readable.fromWeb(response.body),meter,fs.createWriteStream(partial,{flags:offset?'a':'w'}),{signal:idle.signal});
        idle.close();
        // Hash the complete file, including a prefix saved by an earlier run.
        // No partial or resumed data can be enabled before this check passes.
        if(!await verified(partial,item.packedSize,item.packedSha256)){
          const stat=await fsp.stat(partial);
          if(stat.size>=item.packedSize){await fsp.rm(partial,{force:true});onReceived(0);}
          throw new Error('组件下载校验失败。');
        }
        await fsp.rename(partial,target);return;
      }catch(error){
        lastError=error;
        if(signal.aborted)throw signal.reason;
        if(error.retryable===false)throw error;
        idle.close();
        if(attempt<2)await delay(500*(attempt+1),signal);
      }finally{idle.close();}
    }
    throw new Error(`组件下载未完成。已保留下载进度，请检查网络或系统代理后重试，也可以使用“从本地安装”。\n${lastError.message}`);
  }
  async restore(systemSession,onProgress,signal,recovery,localOnly=false){
    onProgress({file:localOnly?'正在验证本地组件':'正在连接下载服务',received:0,total:0,percent:0});
    const current=await this.status();
    if(current.complete)return {...current,repaired:0};
    const bad=await this.issues();
    if(!bad.length)return {...await this.status(),repaired:0};
    const parent=path.dirname(this.installed),cache=path.join(parent,'component-downloads',this.catalog.version);
    await fsp.mkdir(parent,{recursive:true});
    const stage=await fsp.mkdtemp(path.join(parent,'components-stage-'));
    const backup=this.installed+'.previous-'+randomUUID();
    let moved=false,published=false;
    try{
      const sources=new Map(),remote=[];
      for(const item of bad){
        const local=path.join(recovery,item.name+'.gz'),prefixed=path.join(recovery,`${this.assetPrefix}${item.name}.gz`),cached=path.join(cache,item.name+'.gz');
        const supplied=fs.existsSync(local)?local:fs.existsSync(prefixed)?prefixed:null;
        if(supplied){
          if(!await verified(supplied,item.packedSize,item.packedSha256))throw new Error('恢复数据损坏，请重新获取匹配的组件包。');
          sources.set(item.name,supplied);
        }else if(await verified(cached,item.packedSize,item.packedSha256))sources.set(item.name,cached);
        else remote.push(item);
      }
      if(localOnly&&remote.length)throw new Error('所选文件夹缺少匹配的组件。请先完整解压配套组件包，再选择包含 .gz 文件的文件夹。');
      const total=bad.reduce((sum,item)=>sum+item.packedSize,0);
      const done=bad.filter(item=>sources.has(item.name)).reduce((sum,item)=>sum+item.packedSize,0);
      onProgress({file:remote.length?'正在连接下载服务':'正在验证本地组件',received:done,total,percent:Math.floor(done/total*98)});
      const assets=remote.length?this.releaseAssets():null;
      if(remote.length)await fsp.mkdir(cache,{recursive:true});
      // Keep a small fixed connection budget; do not launch ten competing
      // requests or make a slow asset hold up all other components.
      const received=new Map(),stop=new AbortController();
      const downloadSignal=AbortSignal.any([signal,stop.signal]);
      let next=0,failure;
      await Promise.all(Array.from({length:Math.min(3,remote.length)},async()=>{
        try{
          while(next<remote.length){
            downloadSignal.throwIfAborted();
            const item=remote[next++],packed=path.join(cache,item.name+'.gz');
            await this.downloadPacked(assets.get(item.name),packed,item,systemSession,value=>{
              received.set(item.name,value);
              const bytes=done+[...received.values()].reduce((sum,value)=>sum+value,0);
              onProgress({file:bytes?'正在下载运行组件':'正在连接下载服务',received:bytes,total,percent:Math.min(98,Math.floor(bytes/total*98))});
            },downloadSignal);
            sources.set(item.name,packed);
          }
        }catch(error){if(!failure){failure=error;stop.abort(error);}}
      }));
      if(failure)throw failure;
      for(const item of this.catalog.files){
        signal.throwIfAborted();
        const target=path.join(stage,item.name);
        if(!bad.includes(item))await fsp.copyFile(path.join(this.directory,item.name),target);
        else await pipeline(fs.createReadStream(sources.get(item.name)),createGunzip(),bounded(item.size),fs.createWriteStream(target,{flags:'wx'}),{signal});
        if(!await verified(target,item.size,item.sha256))throw new Error('组件校验失败，已保留原程序。');
      }
      signal.throwIfAborted();
      onProgress({file:'正在启用并复查组件',received:total,total,percent:99});
      await fsp.writeFile(path.join(stage,'.nuvylen-components.json'),JSON.stringify({version:this.catalog.version}));
      try{await fsp.rename(this.installed,backup);moved=true;}catch(error){if(error.code!=='ENOENT')throw error;}
      await fsp.rename(stage,this.installed);published=true;this.directory=this.installed;
      onProgress({file:'组件安装完成',received:total,total,percent:100,complete:true});
      return {...await this.status(),repairing:false,repaired:bad.length};
    }finally{
      if(!published&&moved)await fsp.rename(backup,this.installed);
      // Only remove paths created here, under the fixed component parent.
      await fsp.rm(stage,{recursive:true,force:true}).catch(()=>{});
      if(published&&moved)await fsp.rm(backup,{recursive:true,force:true}).catch(()=>{});
      if(published)await fsp.rm(cache,{recursive:true,force:true}).catch(()=>{});
    }
  }
}
