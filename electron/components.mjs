import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {Transform,Readable} from 'node:stream';
import {createGunzip} from 'node:zlib';
import {pipeline} from 'node:stream/promises';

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
    const bad=await this.issues();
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
    },this.abort.signal,options.recovery||this.recovery)
      .finally(()=>{this.repairing=null;this.progress=null;this.abort=null;});
    return this.repairing;
  }
  cancel(){this.abort?.abort(new Error('组件安装已取消。'));}
  async releaseAssets(systemSession,signal){
    if(!this.downloadConfigured)throw new Error('当前为本地测试版，尚未配置在线发布地址。请选择发布者提供的本地组件文件夹。');
    const requestSignal=AbortSignal.any([signal,AbortSignal.timeout(30000)]);
    const url=`https://api.github.com/repos/${this.githubRepository}/releases/tags/${encodeURIComponent(this.releaseTag)}`;
    const response=await systemSession.fetch(url,{headers:{Accept:'application/vnd.github+json','User-Agent':'Nuvylen'},credentials:'omit',signal:requestSignal});
    if(!response.ok||!response.body)throw new Error(`无法读取组件发布信息（HTTP ${response.status}），请检查网络后重试。`);
    const chunks=[];
    await pipeline(Readable.fromWeb(response.body),bounded(2*1024*1024,chunk=>chunks.push(chunk)),new Transform({transform(_chunk,_encoding,cb){cb();}}),{signal:requestSignal});
    const release=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!Array.isArray(release.assets))throw new Error('组件下载服务返回的发布清单无效。');
    const found=new Map();
    for(const item of this.catalog.files){
      const name=`${this.assetPrefix}${item.name}.gz`,asset=release.assets.find(asset=>asset.name===name);
      if(!asset)throw new Error('发布页缺少与当前程序匹配的组件，请联系发布者。');
      found.set(item.name,trustedUrl(asset.browser_download_url));
    }
    return found;
  }
  async downloadPacked(url,target,item,done,total,systemSession,onProgress,signal){
    let lastError;
    for(let attempt=0;attempt<3;attempt++){
      signal.throwIfAborted();
      const requestSignal=AbortSignal.any([signal,AbortSignal.timeout(10*60*1000)]);
      const partial=target+'.partial';
      try{
        const response=await systemSession.fetch(trustedUrl(url),{headers:{'User-Agent':'Nuvylen','Accept-Encoding':'identity'},credentials:'omit',cache:'no-store',signal:requestSignal});
        if(response.url)trustedUrl(response.url);
        if(!response.ok||!response.body)throw new Error(`组件下载失败（HTTP ${response.status}）。`);
        const header=response.headers.get('content-length');
        if(header&&Number(header)!==item.packedSize){await response.body.cancel();throw new Error('组件长度与清单不一致。');}
        const hash=createHash('sha256');let size=0;
        const meter=bounded(item.packedSize,(chunk,received)=>{
          size=received;hash.update(chunk);
          onProgress({file:'正在下载运行组件',received:done+received,total,percent:Math.min(98,Math.floor((done+received)/total*98))});
        });
        await pipeline(Readable.fromWeb(response.body),meter,fs.createWriteStream(partial,{flags:'w'}),{signal:requestSignal});
        if(size!==item.packedSize||hash.digest('hex')!==item.packedSha256)throw new Error('组件下载校验失败。');
        await fsp.rename(partial,target);return;
      }catch(error){
        lastError=error;
        await fsp.rm(partial,{force:true});
        if(signal.aborted)throw signal.reason;
        if(attempt<2)await delay(500*(attempt+1),signal);
      }
    }
    throw new Error(`${lastError.message} 已保留下载完成的组件，可以重试。`);
  }
  async restore(systemSession,onProgress,signal,recovery){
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
      const total=bad.reduce((sum,item)=>sum+item.packedSize,0);
      let done=bad.filter(item=>sources.has(item.name)).reduce((sum,item)=>sum+item.packedSize,0);
      onProgress({file:remote.length?'正在连接下载服务':'正在验证本地组件',received:done,total,percent:Math.floor(done/total*98)});
      const assets=remote.length?await this.releaseAssets(systemSession,signal):null;
      if(remote.length)await fsp.mkdir(cache,{recursive:true});
      for(const item of remote){
        const packed=path.join(cache,item.name+'.gz');
        await this.downloadPacked(assets.get(item.name),packed,item,done,total,systemSession,onProgress,signal);
        sources.set(item.name,packed);done+=item.packedSize;
      }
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
