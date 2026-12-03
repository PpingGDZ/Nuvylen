import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { CacheProgress } from './cache-progress.mjs';
import {reserveOutput,publishOutput} from './output-files.mjs';
import { ownedWorkDir, cleanTaskCache, redact, safeName } from './core.mjs';
import { inspectSource, resourceFetchRedirects } from './network.mjs';
import {downloadFileRanges} from './file-ranges.mjs';
import {idleWatchdog,writeAll,transferFailureReason} from './transfer-control.mjs';
import {assertSourceBody} from './source-response.mjs';
import {markInternetDownload} from './download-origin.mjs';
import {sameResumeUrl,sameFileIdentity,strongValidator,sourceHttpError} from './signed-download.mjs';

const requestedThreads=settings=>settings.threads||Math.min(os.availableParallelism(),8);
const localMediaInput=['-protocol_whitelist','file,pipe','-format_whitelist','mov,mpegts,matroska,webm,aac,mp3,ac3,eac3,flac,ogg,wav,h264,hevc,mpegvideo'];
export function connectionBudget(settings){const tasks=Math.max(1,Math.min(settings.concurrentTasks,settings.globalConnections||Infinity));return{tasks,threads:Math.max(1,Math.min(requestedThreads(settings),Math.floor((settings.globalConnections||Infinity)/tasks))) };}
function retryableStatus(status){return status===408||status===425||status===429||status>=500;}
function delay(ms,signal){if(ms<=0)return Promise.resolve();return new Promise((resolve,reject)=>{if(signal.aborted)return reject(signal.reason||new Error('cancelled'));const timer=setTimeout(done,ms);function done(){signal.removeEventListener('abort',abort);resolve();}function abort(){clearTimeout(timer);signal.removeEventListener('abort',abort);reject(signal.reason||new Error('cancelled'));}signal.addEventListener('abort',abort,{once:true});});}
function createPacer(limit){let nextAt=0;return async(bytes,signal)=>{if(!limit)return;const now=Date.now(),due=Math.max(now,nextAt)+(bytes/(limit*1024*1024))*1000;nextAt=due;await delay(due-now,signal);};}

export class DownloadEngine extends EventEmitter {
  constructor(store,tools,decodeSecret=()=>({}),systemSession){super();this.store=store;this.tools=tools;this.decodeSecret=decodeSecret;this.systemSession=systemSession;this.running=new Map();this.directRetries=new Set();this.closing=false;this.mergeOwner=null;}
  queue(task,direct=false){
    if(!['paused','failed'].includes(task.status)||this.running.has(task.id))return;
    if(direct)this.directRetries.add(task.id);
    else this.directRetries.delete(task.id);
    this.update(task,{status:'queued',error:''});
  }
  update(task,patch){Object.assign(task,patch,{updatedAt:Date.now()});this.store.saveTask(task);this.emit('change');}
  log(task,message){task.logs=[...(task.logs||[]),`${new Date().toISOString()} ${redact(message)}`].slice(-60);}
  async replaceLink(task,url){
    const eligible=()=>!this.closing&&!this.running.has(task.id)&&this.store.tasks.includes(task)&&['paused','failed'].includes(task.status);
    if(!eligible())throw new Error('请在任务暂停或失败后替换链接。');
    const previousUrl=task.url;
    const revision=task.updatedAt;
    const originAndPath=value=>{const u=new URL(value);return u.origin+u.pathname;};
    if(task.secret&&new URL(previousUrl).origin!==new URL(url).origin)throw new Error('此任务带有请求凭据，新链接必须来自原站点。');
    const info=await inspectSource(url,{...this.store.settings,systemSession:this.systemSession},this.decodeSecret(task.secret),AbortSignal.timeout(30000));
    if(!eligible()||task.url!==previousUrl||task.updatedAt!==revision)throw new Error('任务状态已变化，请重新操作。');
    if(task.resumeIdentity&&task.kind!=='file'&&(info.kind!=='hls'||task.kind!=='hls'||!task.fingerprint||task.fingerprint!==info.fingerprint||
      originAndPath(info.url)!==originAndPath(task.resolvedUrl||previousUrl))){
      throw new Error('无法确认新链接与已有缓存属于同一份 HLS 清单。原缓存已保留，请将新链接添加为独立任务。');
    }
    if(task.resumeIdentity&&task.kind==='file'){
      const input=path.join(ownedWorkDir(task.cacheRoot,task.id),'source','input.bin');
      let prior;
      try{prior=JSON.parse(JSON.parse(await fsp.readFile(`${input}.ranges/manifest.json`,'utf8')).identity);}catch{}
      if(!prior)try{prior=JSON.parse(await fsp.readFile(`${input}.json`,'utf8'));}catch{}
      prior||=task.fileIdentity;
      const current={url:info.downloadUrl||url,total:info.total,validator:info.fileValidator};
      if(info.kind!=='file'||!sameFileIdentity(prior,current))
        throw new Error('无法确认新链接与已有缓存属于同一文件。原缓存已保留，请将新链接添加为独立任务。');
    }
    // The cache checks above await disk I/O; do not overwrite a concurrent
    // resume/remove/header change made while validation was in flight.
    if(!eligible()||task.url!==previousUrl||task.updatedAt!==revision)throw new Error('任务状态已变化，请重新操作。');
    this.log(task,'已验证并替换下载链接');
    this.update(task,{url,sourceHost:new URL(url).hostname,status:'queued',error:'',speed:0});
    this.schedule();
  }
  schedule(){
    if(this.closing||this.suspended)return;
    const settings=this.store.settings,queued=this.store.tasks.filter(t=>t.status==='queued');
    const available=Math.max(0,(settings.globalConnections||Infinity)-[...this.running.values()].reduce((n,r)=>n+(r.threads||1),0));
    const slots=Math.min(queued.length,settings.concurrentTasks-this.running.size,available);
    if(slots<1)return;
    // Divide only among tasks starting now; a lone task retains its requested concurrency.
    const threads=Math.max(1,Math.min(requestedThreads(settings),Math.floor(available/slots)));
    for(const task of queued.slice(0,slots)){
      const run={cancelled:false,process:null,abort:new AbortController(),threads,direct:this.directRetries.delete(task.id)};this.running.set(task.id,run);
      run.done=this.run(task,run).finally(()=>{this.running.delete(task.id);this.schedule();});
    }
  }
  async pause(id){const task=this.store.tasks.find(t=>t.id===id);if(!task||task.status==='completed')return;const run=this.running.get(id);if(!run){if(task.status==='queued'){this.directRetries.delete(id);this.update(task,{status:'paused',speed:0});}return;}this.update(task,{status:'pausing'});run.cancelled=true;run.abort.abort();if(run.process){if(process.platform==='win32'){await new Promise(resolve=>{const killer=spawn('taskkill.exe',['/PID',String(run.process.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});killer.on('error',()=>{run.process?.kill();resolve();});killer.on('close',()=>resolve());});}else run.process.kill();}await new Promise(resolve=>{const timer=setInterval(()=>{if(!this.running.has(id)){clearInterval(timer);resolve();}},50);});}
  async shutdown(){
    this.closing=true;
    await Promise.all([...this.running.keys()].map(id=>this.pause(id)));
    // A task may already say "completed" while cache cleanup still awaits I/O.
    // Wait for its whole lifecycle before the caller closes the database.
    await Promise.allSettled([...this.running.values()].map(run=>run.done));
  }
  async run(task,run){
    let monitor,nativeOutputs;
    try{
      this.update(task,{status:'probing',error:'',speed:0});
      const settings={...this.store.settings,systemSession:this.systemSession};
      if(run.direct)settings.networkMode='direct';
      const headers=this.decodeSecret(task.secret);
      this.update(task,{networkMode:settings.networkMode,systemProxyUsed:null});
      if(settings.networkMode==='system'){
        const resolved=await this.systemSession.resolveProxy(task.url);
        if(run.cancelled)throw new Error('cancelled');
        this.update(task,{systemProxyUsed:resolved?resolved.trim().toUpperCase()!=='DIRECT':null});
      }
      let threads=run.threads||connectionBudget(settings).threads;
      this.log(task,`开始任务；网络=${settings.networkMode||'direct'}；每任务连接=${threads}；全局上限=${settings.globalConnections||"不限"}；转码=${task.transcode?'是':'否'}`);
      const probeStarted=performance.now();
      const info=await inspectSource(task.url,{...settings,onInspectEvent:message=>this.log(task,message)},headers,run.abort.signal); if(run.cancelled)throw new Error('cancelled');
      // File transfers are I/O bound. Explicit connection/global limits still
      // take precedence; HLS keeps its established worker budget.
      if(info.kind==='file'&&!settings.threads&&!settings.globalConnections){threads=16;run.threads=threads;}
      this.log(task,`源预检耗时=${Math.round(performance.now()-probeStarted)} ms；类型=${info.kind}`);
      if(info.downloadUrl)this.log(task,`已解析视频中转地址；使用原始媒体文件下载；可用媒体节点=${new URL(info.url).hostname}`);
      if(info.kind!=='file'&&!fs.existsSync(this.tools.re))throw new Error('流媒体下载组件缺失，请检查组件状态。');
      if(task.resumeIdentity && info.kind!==task.kind)throw new Error('资源格式已变化，不能复用旧缓存。请创建新任务。');
      if(task.fingerprint && info.fingerprint && task.fingerprint!==info.fingerprint)throw new Error('播放清单内容已变化，为避免拼接错误，未复用缓存。请创建新任务。');
      task.fingerprint=info.fingerprint;
      task.resolvedUrl=info.url;
      task.kind=info.kind;task.duration=info.duration;task.total=info.total;
      task.contentType=info.contentType||'';
      task.speedSource=info.kind==='file'?'network':'cache';
      if(task.userNamed===false){const title=safeName(info.title);if(task.title!==title){task.title=title;task.outputPath='';}}
      if(info.kind==='file'){
        task.fileIdentity={url:info.downloadUrl||task.url,total:info.total,validator:info.fileValidator};
        task.output=info.extension||'bin';
        if(task.outputPath&&path.extname(task.outputPath).slice(1).toLowerCase()!==task.output)task.outputPath='';
        task.fileName=info.fileName||'';
      }
      else if(!fs.existsSync(this.tools.ffmpeg)||!fs.existsSync(this.tools.ffprobe))throw new Error('视频处理组件缺失，请在设置 → 组件与诊断中检查。');
      const work=ownedWorkDir(task.cacheRoot,task.id);fs.mkdirSync(work,{recursive:true});fs.writeFileSync(path.join(work,'.nuvylen-owner'),task.id);
      // Stable title and working directory are essential for RE's completed-segment reuse.
      const raw=path.join(work,'source');fs.mkdirSync(raw,{recursive:true});fs.mkdirSync(task.saveDir,{recursive:true});
      task.outputPath=reserveOutput(task,this.store.tasks,settings.collision);
      const staged=path.join(path.dirname(task.outputPath),`.${task.id}.pending.${task.output}`);
      this.update(task,{status:'downloading',resumeIdentity:true});
      if(info.kind==='file'){
        const inputFile=path.join(raw,'input.bin');
        if(!fs.existsSync(inputFile))await this.downloadFile(task,run,info,info.downloadHeaders||headers,settings,inputFile,info.downloadUrl||task.url,threads);
        if(run.cancelled)throw new Error('cancelled');
        const fileSize=fs.statSync(inputFile).size;
        if(task.total&&fileSize!==task.total)throw new Error(`文件长度校验失败（${fileSize}/${task.total} 字节）；缓存已保留，可重试。`);
        const check=await fsp.open(inputFile,'r');
        try{
          const prefix=Buffer.alloc(8192),{bytesRead}=await check.read(prefix,0,prefix.length,0);
          assertSourceBody(prefix.subarray(0,bytesRead),{url:info.url,extension:info.extension,fileName:info.fileName,contentType:info.contentType});
        }catch(error){
          // An HTTP-200 error document must never become a completed file or
          // be reused forever as an already assembled download on retry.
          await check.close();await fsp.rm(inputFile,{force:true});throw error;
        }finally{await check.close().catch(()=>{});}
        await fsp.copyFile(inputFile,staged);
        if(run.cancelled)throw new Error('cancelled');
        this.update(task,{status:'verifying',progress:99,speed:0});
        await publishOutput(staged,task,this.store.tasks,this.store.settings.collision);
        try{await markInternetDownload(task.outputPath,task.url);}catch{this.log(task,'当前文件系统未能写入 Windows 下载来源标记。');}
        this.log(task,`文件下载完成；类型=${info.contentType||'未知'}；大小=${fileSize} B；原样保存，未进行媒体合并`);
        this.update(task,{status:'completed',progress:100,downloaded:fileSize,total:fileSize,speed:0,completedAt:Date.now()});
        if(this.store.settings.cleanup){try{await cleanTaskCache(task);task.cacheCleaned=true;this.store.saveTask(task);}catch(error){this.log(task,`文件已保存，临时文件清理失败：${error.message}`);this.store.saveTask(task);}}
        this.emit('completed',task);this.emit('change');return;
      }
      else {
        // A paused merge can leave complete tracks from a previous run. RE
        // chooses another filename on collision; merge only this run's output,
        // or old and new tracks would be included twice after resuming.
        const previousOutputs=new Map(fs.readdirSync(raw).map(name=>{
          const stat=fs.statSync(path.join(raw,name));return[name,`${stat.size}:${stat.mtimeMs}`];
        }));
        // The patched native engine consumes task credentials from its private
        // child environment instead of exposing them in the process command line.
        run.nativeEnvironment={
          DOTNET_BUNDLE_EXTRACT_BASE_DIR:path.join(path.dirname(this.tools.re),'.nuvylen-runtime'),
          NUVYLEN_NETWORK_POLICY:'1',NUVYLEN_ALLOW_LOCAL_NETWORK:settings.allowLocalNetwork?'1':'0',
          NUVYLEN_REQUEST_INPUT:info.url,NUVYLEN_REQUEST_ORIGIN:new URL(info.url).origin,
          NUVYLEN_REQUEST_HEADERS:JSON.stringify(Object.fromEntries(new Headers(info.sourceHeaders||{'User-Agent':settings.userAgent,...headers}))),
          NUVYLEN_REQUEST_PROXY:settings.networkMode==='custom'?settings.proxy||'':''
        };
        const args=['https://nuvylen.invalid/','--tmp-dir',path.join(work,'parts'),'--save-dir',raw,'--save-name','media','--thread-count',String(threads),'--download-retry-count',String(settings.retries),'--http-request-timeout',String(settings.timeout),'--auto-select','--no-ansi-color','--no-log','--del-after-done','false','--ffmpeg-binary-path',this.tools.ffmpeg,'--use-system-proxy',String(settings.networkMode==='system')];
        if(task.quality!=='best')args.push('-sv',`res="^[0-9]+x(?:${task.quality})$":for=best`);
        args.push('--ui-language','en-US','--disable-update-check','--binary-merge','true');
        if(settings.speedLimit)args.push('--max-speed',`${settings.speedLimit*8}M`);
        let lastLog=0,lastBytes=null,lastWrite=Date.now(),firstWrite=true,stalled=false;
        const retries=new Map();
        monitor=await new CacheProgress(path.join(work,'parts'),patch=>{
          if(run.cancelled||task.status!=='downloading')return;
          const now=Date.now();
          if(lastBytes!==null&&patch.downloaded>lastBytes){
            if(firstWrite){this.log(task,`首批新分片数据写入；距任务开始=${Math.round(performance.now()-probeStarted)} ms`);firstWrite=false;}
            if(stalled)this.log(task,`分片写入恢复；停滞=${Math.round((now-lastWrite)/1000)} s`);
            lastWrite=now;stalled=false;
          }else if(!stalled&&now-lastWrite>=12000&&(!patch.totalSegments||patch.completedSegments<patch.totalSegments)){
            this.log(task,`分片无新增写入 12 秒；已完成=${patch.completedSegments}/${patch.totalSegments}`);stalled=true;
          }
          lastBytes=patch.downloaded;
          if(Date.now()-lastLog>10000){lastLog=Date.now();this.log(task,`下载进度：有效缓存=${patch.downloaded} B；分片=${patch.completedSegments}/${patch.totalSegments}；落盘速度=${Math.round(patch.speed)} B/s`);}
          this.update(task,{...patch,speedSource:'cache'});
        }).start();
        try{
          await this.command(this.tools.re,args,run,task,work,chunk=>{
            for(const line of chunk.split(/[\r\n]+/)){
              const http=line.match(/(?:status code|HTTP)\s*[:(]?\s*([45]\d\d)\b/i)?.[1];
              const reason=http?`HTTP ${http}`:/timed?\s*out|timeout/i.test(line)?'超时':/\bretr(?:y|ies|ying)\b/i.test(line)?'重试提示':null;
              if(reason)retries.set(reason,(retries.get(reason)||0)+1);
            }
          });
        }catch(error){
          if(retries.has('HTTP 403')&&!run.cancelled)throw new Error('分片请求收到 HTTP 403。请刷新网页获取有效地址，再使用「替换链接并继续」。');
          throw error;
        }finally{
          if(retries.size)this.log(task,`引擎提示：${[...retries].map(([reason,count])=>`${reason} × ${count}`).join('，')}`);
        }
        await monitor.close();monitor=null;
        nativeOutputs=new Set(fs.readdirSync(raw).filter(name=>{
          const stat=fs.statSync(path.join(raw,name));return previousOutputs.get(name)!==`${stat.size}:${stat.mtimeMs}`;
        }));
      }
      if(run.cancelled)throw new Error('cancelled');
      const files=fs.readdirSync(raw).filter(n=>(!nativeOutputs||nativeOutputs.has(n))&&/\.(?:mp4|m4a|aac|ts|mkv|webm|bin|m4v|ac3|eac3)$/i.test(n)).map(n=>path.join(raw,n));
      if(!files.length)throw new Error('未找到完整媒体轨道，缓存已保留，可重试。');
      this.update(task,{status:'merge-wait',progress:94,speed:0});
      while(this.mergeOwner&&this.mergeOwner!==task.id){if(run.cancelled)throw new Error('cancelled');await new Promise(resolve=>setTimeout(resolve,100));}
      if(run.cancelled)throw new Error('cancelled');this.mergeOwner=task.id;
      this.log(task,`开始本地封装；输入轨道=${files.length}；模式=${task.transcode?'转码':'流复制'}；仅同时处理一个合并任务`);
      this.update(task,{status:'merging',progress:95,speed:0});
      let reusable=false;
      if(files.length===1&&!task.transcode){
        const probe=JSON.parse(await this.command(this.tools.ffprobe,['-v','error',...localMediaInput,'-show_entries','format=format_name','-of','json',files[0]],run,task,work));
        reusable=task.output==='mp4'?/\bmp4\b/.test(probe.format?.format_name||''):/\bmatroska\b/.test(probe.format?.format_name||'');
      }
      if(reusable){
        this.log(task,'输入已是目标容器，复用媒体数据，避免重复封装与 faststart 全文件重写');
        await fsp.rm(staged,{force:true});
        try{await fsp.link(files[0],staged);}catch{await fsp.copyFile(files[0],staged);}
      }else{
      const args=['-hide_banner','-nostdin','-y','-threads','2'];for(const file of files)args.push(...localMediaInput,'-i',file);
      for(let i=0;i<files.length;i++)args.push('-map',`${i}:v?`,'-map',`${i}:a?`);
      args.push('-c','copy');
      if(task.transcode)args.push('-c:v','h264_mf','-threads','2','-b:v','6000k','-c:a','aac','-b:a','192k');
      args.push(staged);
      try{await this.command(this.tools.ffmpeg,args,run,task,work);}catch(error){if(!run.cancelled)try{fs.rmSync(staged,{force:true});}catch{}throw error;}
      }
      if(run.cancelled)throw new Error('cancelled');
      this.update(task,{status:'verifying',progress:99});
      const result=await this.command(this.tools.ffprobe,['-v','error',...localMediaInput,'-show_entries','format=duration,size:stream=codec_type','-of','json',staged],run,task,work);
      const meta=JSON.parse(result);if(!meta.streams?.some(s=>s.codec_type==='video'||s.codec_type==='audio')||Number(meta.format?.size)<100)throw new Error('成品检查失败，缓存已保留。');
      if(task.duration && Number(meta.format.duration)+Math.max(2,task.duration*.01)<task.duration)throw new Error('成品时长不足，可能存在缺失分片。缓存已保留。');

      await publishOutput(staged,task,this.store.tasks,this.store.settings.collision);
      try{await markInternetDownload(task.outputPath,task.url);}catch{this.log(task,'当前文件系统未能写入 Windows 下载来源标记。');}
      this.log(task,`成品检查成功；大小=${Number(meta.format.size)} B；时长=${Number(meta.format.duration)||task.duration} s`);
      this.update(task,{status:'completed',progress:100,duration:Number(meta.format.duration)||task.duration,downloaded:Number(meta.format.size),total:Number(meta.format.size),completedAt:Date.now()});
      if(this.store.settings.cleanup){try{await cleanTaskCache(task);task.cacheCleaned=true;this.store.saveTask(task);}catch(error){this.log(task,`视频已保存，临时文件清理失败：${error.message}`);this.store.saveTask(task);}}
      this.emit('completed',task);this.emit('change');
    }catch(error){
      if(monitor){await monitor.close();if(monitor.snapshot)Object.assign(task,monitor.snapshot,{speed:0});monitor=null;}
      if(run.cancelled){this.log(task,`任务已暂停，缓存保留 ${task.downloaded||0} B`);this.update(task,{status:'paused',speed:0});}else{this.log(task,error.message);this.update(task,{status:'failed',error:redact(error.message),speed:0});}
    }
    finally{if(monitor)await monitor.close();if(this.mergeOwner===task.id)this.mergeOwner=null;}
  }
  async downloadFile(task,run,info,headers,settings,file,sourceUrl,threads=1){
    const url=sourceUrl||task.url,pacer=createPacer(settings.speedLimit);
    if(info.total>=4*1024*1024&&threads>1&&await this.downloadFileRanges(task,run,info,headers,settings,file,url,threads,pacer))return;
    await this.downloadFileStream(task,run,info,headers,settings,file,url,pacer);
    await fsp.rm(`${file}.ranges`,{recursive:true,force:true});
  }
  async downloadFileStream(task,run,info,headers,settings,file,url,pacer){
    const temp=`${file}.part`,sidecar=`${file}.json`,maxRetries=Math.max(0,settings.retries||0);let lastError;
    let old;try{old=JSON.parse(fs.readFileSync(sidecar,'utf8'));}catch{}
    for(let attempt=0;attempt<=maxRetries;attempt++){
      if(run.cancelled)throw new Error('cancelled');
      let offset=fs.existsSync(temp)?fs.statSync(temp).size:0;
      if(!(old?.url===url||strongValidator(old?.validator)&&sameResumeUrl(old?.url,url))||!old?.validator||!old?.total||info.total&&old.total!==info.total||offset>=old.total)offset=0;
      const requestHeaders={'User-Agent':settings.userAgent,'Accept-Encoding':'identity',...headers};
      if(offset){requestHeaders.Range=`bytes=${offset}-`;requestHeaders['If-Range']=old.validator;}
      const idle=idleWatchdog(settings.timeout,[run.abort.signal]);let response,responseUrl;
      try{({response,url:responseUrl}=await resourceFetchRedirects(url,settings,{headers:requestHeaders,signal:idle.signal,fileTransfer:true,onQueued:idle.pause,onDispatch:idle.reset},idle.reset));}
      catch(error){idle.close();if(run.cancelled)throw new Error('cancelled');lastError=idle.timedOut?new Error(`下载连续 ${settings.timeout} 秒没有收到数据`,{cause:error}):error;this.log(task,`文件连接异常；原因=${transferFailureReason(error,idle.timedOut)}`);if(!settings.fileCompatibility){settings.fileCompatibility=true;this.log(task,'文件连接失败，保持当前网络路线使用兼容连接重试');attempt--;continue;}if(attempt<maxRetries){this.log(task,`文件连接中断，${attempt+1}/${maxRetries} 次重试`);await delay(Math.min(5000,500*2**attempt),run.abort.signal);continue;}throw lastError;}
      if([426,505].includes(response.status)&&!settings.fileCompatibility){await response.body?.cancel();idle.close();settings.fileCompatibility=true;attempt--;continue;}
      if(response.status===416&&offset){await response.body?.cancel();idle.close();await fsp.rm(temp,{force:true});old=null;offset=0;if(attempt>0)attempt--;continue;}
      if(response.status===408||response.status===429||response.status>=500){await response.body?.cancel();idle.close();lastError=sourceHttpError(response,responseUrl);if(attempt<maxRetries){this.log(task,`服务器暂时不可用（HTTP ${response.status}），${attempt+1}/${maxRetries} 次重试`);await delay(Math.min(10000,1000*2**attempt),run.abort.signal);continue;}throw lastError;}
      if(!response.ok){await response.body?.cancel();idle.close();throw sourceHttpError(response,responseUrl);}
      const responseValidator=response.headers.get('etag')||response.headers.get('last-modified')||'';
      const contentRange=response.headers.get('content-range')||'';
      const encoded=Boolean(response.headers.get('content-encoding')&&!/^identity$/i.test(response.headers.get('content-encoding').trim()));
      if(encoded&&response.status===206){await response.body?.cancel();idle.close();throw new Error('服务器返回压缩的分段响应，无法可靠校验文件。请重新获取支持完整文件下载的链接。');}
      if(offset&&(response.status!==206||responseValidator!==old.validator||contentRange!==`bytes ${offset}-${old.total-1}/${old.total}`)){
        await response.body?.cancel();idle.close();await fsp.rm(temp,{force:true});old=null;
        if(attempt>0)attempt--;continue;
      }
      if(response.status===206&&!offset){
        const match=contentRange.match(/^bytes 0-(\d+)\/(\d+)$/i);
        if(!match){await response.body?.cancel();idle.close();throw new Error('服务器返回了无法校验的分段响应，未保存成品。');}
      }
      const rangeTotal=Number(contentRange.match(/^bytes \d+-\d+\/(\d+)$/i)?.[1])||0;
      const bodyLength=encoded?0:Number(response.headers.get('content-length'))||0;
      const total=encoded?0:rangeTotal||bodyLength+offset||info.total||old?.total;
      if((total||encoded)&&task.total!==total)this.update(task,{total});
      if(offset&&bodyLength&&total&&bodyLength!==total-offset){await response.body?.cancel();idle.close();await fsp.rm(temp,{force:true});old=null;if(attempt>0)attempt--;continue;}
      const validator=encoded?'':responseValidator||'';
      fs.writeFileSync(sidecar,JSON.stringify({url,validator,total}));old={url,validator,total};
      const fd=await fsp.open(temp,offset?'a':'w');let bytes=offset,last=Date.now(),lastBytes=offset;
      try{
        for await(const chunk of response.body){if(run.cancelled)throw new Error('cancelled');idle.pause();await pacer(chunk.length,run.abort.signal);await writeAll(fd,chunk);bytes+=chunk.length;idle.reset();
          const now=Date.now();if(now-last>=500){this.update(task,{downloaded:bytes,total,speed:(bytes-lastBytes)/((now-last)/1000),progress:total?Math.min(94,bytes/total*94):0});last=now;lastBytes=bytes;}}
        await fd.close();idle.close();
      }catch(error){await fd.close().catch(()=>{});await response.body?.cancel().catch(()=>{});idle.close();if(run.cancelled)throw new Error('cancelled');lastError=idle.timedOut?new Error(`下载连续 ${settings.timeout} 秒没有收到数据`,{cause:error}):error;this.log(task,`文件数据流异常；已接收=${bytes} B；原因=${transferFailureReason(error,idle.timedOut)}`);if(attempt<maxRetries){this.log(task,`文件数据流中断，${attempt+1}/${maxRetries} 次重试；已接收 ${bytes} B`);await delay(Math.min(5000,500*2**attempt),run.abort.signal);continue;}throw lastError;}
      const expectedTotal=encoded?0:total||info.total;
      if(expectedTotal&&bytes!==expectedTotal){lastError=new Error(`文件接收长度不足（${bytes}/${expectedTotal} 字节）`);if(attempt<maxRetries){this.log(task,`${lastError.message}，正在续传`);continue;}throw lastError;}
      await fsp.rename(temp,file);return;
    }
    throw lastError||new Error('文件下载失败，请重试。');
  }
  async downloadFileRanges(...args){return downloadFileRanges(this,...args);}
  command(binary,args,run,task,cwd,onLine){return new Promise((resolve,reject)=>{
    if(run.cancelled)return reject(new Error('cancelled'));
    const child=spawn(binary,args,{cwd,windowsHide:true,shell:false,stdio:['ignore','pipe','pipe'],env:{...process.env,NO_COLOR:'1',...(binary===this.tools.re?run.nativeEnvironment:{})}});run.process=child;
    try{os.setPriority(child.pid,os.constants.priority.PRIORITY_BELOW_NORMAL);}catch{}
    let result='',tail='';const capture=binary===this.tools.ffprobe;
    if(capture)child.stdout.on('data',chunk=>{result+=chunk.toString();if(result.length>1024*1024)child.kill();});
    const consume=chunk=>{const text=chunk.toString().replace(/\x1b\[[0-9;]*[a-zA-Z]/g,'');tail=(tail+text).slice(-6000);onLine?.(text);};
    child.stdout.on('data',consume);child.stderr.on('data',consume);
    child.on('error',reject);child.on('close',code=>{run.process=null;if(run.cancelled)return reject(new Error('cancelled'));if(code!==0){this.log(task,tail);reject(new Error(/NUVYLEN_POLICY/.test(tail)?'资源包含不安全的地址或跳转，已停止下载；请检查链接。自有局域网资源需在网络设置中允许。':`${path.basename(binary)} 执行失败（${code}）。请查看任务详情；分片缓存已保留。`));}else resolve(result);});
  });}
}
