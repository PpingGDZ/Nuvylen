import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {resourceFetchRedirects} from './network.mjs';
import {RequestGate,idleWatchdog,writeAll,retryDelay,retryAfterMs,transferFailureReason} from './transfer-control.mjs';
import {azureSas,sameFileIdentity,sourceHttpError,planSignedRanges} from './signed-download.mjs';
const encodedResponse=response=>Boolean(response.headers.get('content-encoding')&&!/^identity$/i.test(response.headers.get('content-encoding').trim()));

function validatorOf(headers){
  const etag=headers.get('etag');
  return etag&&!/^W\//i.test(etag)?etag:(headers.get('last-modified')||'');
}
function protocolError(reason){const error=new Error(reason);error.rangeProtocol=true;return error;}

export async function downloadFileRanges(engine,task,run,info,headers,settings,file,url,threads,pacer){
  const baseHeaders={'User-Agent':settings.userAgent,'Accept-Encoding':'identity',...headers};
  const request=async(extra,idle)=>resourceFetchRedirects(url,settings,{
    headers:{...baseHeaders,...extra},signal:idle.signal,fileTransfer:true,onQueued:idle.pause,onDispatch:idle.reset
  },idle.reset);
  const probeIdle=idleWatchdog(settings.timeout,[run.abort.signal]);let probe;
  try{probe=await request({Range:'bytes=0-0'},probeIdle);}
  catch(error){if(run.cancelled)throw new Error('cancelled');settings.fileCompatibility=true;engine.log(task,'分块探测连接失败，使用兼容连接下载');return false;}
  finally{probeIdle.close();}
  const response=probe.response,total=info.total,validator=validatorOf(response.headers);
  const supported=response.status===206&&response.headers.get('content-range')===`bytes 0-0/${total}`&&Boolean(validator)&&!encodedResponse(response);
  await response.body?.cancel();
  if(!supported){
    if(response.status===401||response.status===403)throw sourceHttpError(response,probe.url);
    if([426,505].includes(response.status))settings.fileCompatibility=true;
    return false;
  }

  const dir=`${file}.ranges`,manifestPath=path.join(dir,'manifest.json'),identity=JSON.stringify({url,total,validator});
  let manifest;try{manifest=JSON.parse(await fsp.readFile(manifestPath,'utf8'));}catch{}
  let priorIdentity;try{priorIdentity=JSON.parse(manifest?.identity);}catch{}
  const sameIdentity=sameFileIdentity(priorIdentity,{url,total,validator});
  // Migrate the original fixed layout without throwing away its partial files.
  // Prior log records retain the connection count even if settings changed.
  let chunkSize;
  if(sameIdentity&&manifest.version===2&&Number.isSafeInteger(manifest.chunkSize)&&manifest.chunkSize>0)chunkSize=manifest.chunkSize;
  else if(sameIdentity&&!manifest.version){
    const starts=(task.logs||[]).filter(line=>/开始任务；.*每任务连接=(\d+)/.test(line));
    const previous=starts.length>1?starts.at(-2):undefined;
    const oldThreads=Number(previous?.match(/每任务连接=(\d+)/)?.[1]);
    if(oldThreads)chunkSize=Math.ceil(total/Math.min(oldThreads,8,Math.ceil(total/(2*1024*1024))));
    else{
      // A completed non-final legacy part reveals its exact original layout.
      for(const index of manifest.done||[]){try{const stat=await fsp.stat(path.join(dir,`${index}.part`));if(stat.size&&index*stat.size+stat.size<total){chunkSize=stat.size;break;}}catch{}}
      if(!chunkSize)engine.log(task,'旧缓存缺少可确认的分块布局，重新验证下载，避免错误拼接');
    }
  }
  if(!chunkSize){
    await fsp.rm(dir,{recursive:true,force:true});
    chunkSize=Math.max(2*1024*1024,Math.ceil(total/1024/65536)*65536);
  }
  await fsp.mkdir(dir,{recursive:true});
  const parts=Math.ceil(total/chunkSize),length=index=>Math.min(chunkSize,total-index*chunkSize);
  const partPath=index=>path.join(dir,`${index}.part`);
  const offsets=await Promise.all(Array.from({length:parts},async(_,index)=>{
    try{const stat=await fsp.lstat(partPath(index));if(!stat.isFile()||stat.isSymbolicLink()||stat.size>length(index)){await fsp.rm(partPath(index),{force:true});return 0;}return stat.size;}catch(error){if(error.code==='ENOENT')return 0;throw error;}
  }));
  manifest={version:2,identity,chunkSize,done:offsets.flatMap((n,i)=>n===length(i)?[i]:[])};
  // Layout is immutable across concurrency changes. Sizes on disk are the resume
  // journal, so no per-packet database/manifest writes are needed.
  const persist=()=>fs.writeFileSync(manifestPath,JSON.stringify(manifest));persist();
  const expiring=Boolean(azureSas(probe.url));
  let transportLimit=16;
  if(expiring&&settings.networkMode==='system'&&!new Headers(baseHeaders).has('referer')){
    const route=String(await settings.systemSession.resolveProxy(probe.url)).trim();
    if(!/^DIRECT$/i.test(route)||settings.fileCompatibility)transportLimit=6;
  }
  const maximum=Math.max(1,Math.min(threads,transportLimit,parts)),gate=new RequestGate(expiring?maximum:Math.min(8,maximum));
  const stop=new AbortController(),signal=AbortSignal.any([run.abort.signal,stop.signal]);
  let cursor=0,leaseCursor=0,groupSize=1,failure,fallbackReason='',wireBytes=0,lastWire=0,lastAt=Date.now(),peakLimit=gate.limit,lastPressure=0,queuedMs=0,requests=0,retries=0;
  const downloaded=()=>offsets.reduce((sum,n)=>sum+n,0);
  const update=(force=false)=>{const now=Date.now();if(force||now-lastAt>=500){engine.update(task,{downloaded:downloaded(),total,speed:(wireBytes-lastWire)/Math.max(.001,(now-lastAt)/1000),progress:Math.min(94,downloaded()/total*94)});lastAt=now;lastWire=wireBytes;}};
  const pressure=()=>{lastPressure=Date.now();gate.limit=Math.max(1,Math.floor(gate.limit/2));};
  let growthBytes=0;
  const growth=setInterval(()=>{
    const now=Date.now();
    if(wireBytes>growthBytes&&now-lastPressure>=4000&&gate.limit<maximum){gate.limit=Math.min(maximum,gate.limit+2);gate.drain();peakLimit=Math.max(peakLimit,gate.limit);}
    growthBytes=wireBytes;update();
  },2000);
  const initial=downloaded();engine.update(task,{downloaded:initial,total,progress:Math.min(94,initial/total*94)});
  engine.log(task,`文件动态分块；块数=${parts}；最大连接=${maximum}；复用缓存=${initial} B`);
  // Keep the small durable blocks, but cover the outstanding file with long
  // responses admitted before the SAS expires. Streaming still uses bounded
  // buffers and the configured connection/idle-timeout limits.
  const leases=expiring?planSignedRanges(offsets,chunkSize,total,maximum):null;
  const startedAt=Date.now();
  if(expiring)engine.log(task,`临时授权下载：预排区间=${leases.ranges.length}；连接=${maximum}；轮数=${leases.waves}；跨缓存额外流量上限=${leases.bridgedBytes} B；异常断线仍需有效链接`);

  const worker=async()=>{
    while(!signal.aborted&&failure?.code!=='SOURCE_LINK_EXPIRED'){
      let release;
      try{release=await gate.acquire(signal);}catch{return;}
      if(failure?.code==='SOURCE_LINK_EXPIRED'){release();return;}
      const lease=expiring?leases.ranges[leaseCursor++]:null;
      const index=expiring?lease?.index:cursor++;
      if(index===undefined||index>=parts){release();return;}
      let last=lease?.last??index;
      // Fast connections fetch adjacent blocks in one response, keeping the
      // small durable block layout without paying a round-trip per block.
      const batch=Math.min(groupSize,Math.max(1,Math.floor((parts-index)/gate.limit)));
      if(!expiring&&!offsets[index])while(last-index+1<batch&&cursor<parts&&!offsets[cursor])last=cursor++;
      try{
        if(offsets[index]===length(index))continue;
        const end=Math.min(total-1,(last+1)*chunkSize-1);
        for(let attempt=0;attempt<=Math.max(0,settings.retries||0);attempt++){
          signal.throwIfAborted();
          let current=index;while(current<=last&&offsets[current]===length(current))current++;
          if(current>last)break;
          if(failure?.code==='SOURCE_LINK_EXPIRED')return;
          const offset=offsets.slice(index,last+1).reduce((a,b)=>a+b,0),start=current*chunkSize+offsets[current];
          if(start>end)break;
          const idle=idleWatchdog(settings.timeout,[signal]);let response,fd,queuedAt=Date.now(),received=0;
          try{
            const requestStarted=Date.now();
            const opened=await resourceFetchRedirects(url,settings,{
              headers:{...baseHeaders,Range:`bytes=${start}-${end}`,'If-Range':validator},
              signal:idle.signal,fileTransfer:true,onQueued:()=>{queuedAt=Date.now();idle.pause();},onDispatch:()=>{queuedMs+=Date.now()-queuedAt;requests++;idle.reset();}
            },idle.reset);response=opened.response;
            if(expiring){
              const serverTime=Date.parse(response.headers.get('date')||''),sas=azureSas(opened.url);
              engine.log(task,`授权区间 ${index+1}-${last+1} 响应；HTTP=${response.status}；距开始=${Date.now()-startedAt} ms；剩余授权=${sas&&Number.isFinite(serverTime)?Math.floor((sas.expiry-serverTime)/1000)+' s':'未知'}；重试=${attempt}`);
            }
            if([408,425,429].includes(response.status)||response.status>=500){
              const error=sourceHttpError(response,opened.url);error.retryMs=retryAfterMs(response.headers,Math.min(10000,500*2**attempt));throw error;
            }
            if(response.status===401||response.status===403)throw sourceHttpError(response,opened.url);
            const contentLength=Number(response.headers.get('content-length'))||0;
            if(response.status!==206||response.headers.get('content-range')!==`bytes ${start}-${end}/${total}`||validatorOf(response.headers)!==validator||contentLength&&contentLength!==end-start+1||encodedResponse(response))throw protocolError('服务器不再支持原分块或文件身份发生变化');
            for await(const chunk of response.body){
              signal.throwIfAborted();
              if(received+chunk.length>end-start+1)throw protocolError('分块响应超出声明区间');
              idle.pause();await pacer(chunk.length,signal);
              let consumed=0;
              while(consumed<chunk.length){
                const position=start+received+consumed,within=position-current*chunkSize;
                const count=Math.min(chunk.length-consumed,length(current)-within);
                // Bridged cache bytes are consumed from the response but never
                // appended or counted as new progress. Every write stays at the
                // next missing byte of this worker's exclusive block.
                const skip=Math.min(count,Math.max(0,offsets[current]-within));
                if(skip<count){
                  if(within+skip!==offsets[current])throw protocolError('分块写入位置不连续');
                  if(!fd)fd=await fsp.open(partPath(current),offsets[current]?'a':'w');
                  await writeAll(fd,chunk.subarray(consumed+skip,consumed+count));offsets[current]+=count-skip;
                }
                consumed+=count;
                if(within+count===length(current)){await fd?.close();fd=null;current++;}
              }
              received+=chunk.length;wireBytes+=chunk.length;idle.reset();update();
            }
            if(received!==end-start+1)throw new Error('分块数据提前结束');
            // Aim for about one second of data per request, at most 8 MiB.
            const perSecond=received/Math.max(.05,(Date.now()-requestStarted)/1000);
            groupSize=Math.max(1,Math.min(4,Math.floor(8*1024*1024/chunkSize),Math.floor(perSecond/chunkSize)));
            break;
          }catch(error){
            await fd?.close().catch(()=>{});fd=null;
            await response?.body?.cancel().catch(()=>{});idle.close();
            if(signal.aborted)return;
            engine.log(task,`分块 ${index+1}-${last+1} 异常；阶段=${response?'接收':'建立连接'}；本次接收=${received} B；原因=${transferFailureReason(error,idle.timedOut)}`);
            if(error.rangeProtocol){fallbackReason=error.message;stop.abort(error);return;}
            if(error.status===401||error.status===403)throw error;
            if(['ENOSPC','EDQUOT','EACCES','EPERM','EIO','EROFS','EMFILE','ENFILE'].includes(error.code))throw new Error('本地缓存写入失败，请检查磁盘空间和保存权限。已有缓存已保留。',{cause:error});
            if(offsets.slice(index,last+1).every((n,i)=>n===length(index+i)))break;
            // One reset after useful data does not imply server overload. A
            // wholesale reduction here made a single transient reset slower.
            if([429,503].includes(error.status)||idle.timedOut||attempt>0)pressure();
            if(attempt>=Math.max(0,settings.retries||0))throw new Error(`分块连接中断，已保留 ${downloaded()} 字节，可继续下载。${idle.timedOut?`连续 ${settings.timeout} 秒无数据。`:''}`,{cause:error});
            retries++;engine.log(task,`分块 ${index+1}/${parts} 重试 ${attempt+1}/${settings.retries}；保留 ${offsets[index]} B；并发调整=${gate.limit}`);
            const retryWait=offsets.slice(index,last+1).reduce((a,b)=>a+b,0)>offset?250:500;
            release();release=null;
            await retryDelay(error.retryMs??Math.min(5000,retryWait*2**attempt),signal);
            release=await gate.acquire(signal);
          }finally{idle.close();}
        }
      }catch(error){
        if(!signal.aborted){
          if(error.code==='SOURCE_LINK_EXPIRED'){
            if(failure?.code!=='SOURCE_LINK_EXPIRED')engine.log(task,'新请求的授权已过期；停止补发请求，已获准的数据流继续接收并保存');
            failure??=error;
          }else{failure=error;stop.abort(error);}
        }
      }
      finally{release?.();}
    }
  };
  try{
    await Promise.all(Array.from({length:maximum},worker));
    // One journal flush per stopped/completed transfer; file lengths already
    // preserve partial progress across a crash. Avoid synchronous writes for
    // every small block on the network event loop.
    manifest.done=offsets.flatMap((n,i)=>n===length(i)?[i]:[]);persist();
    if(run.cancelled||run.abort.signal.aborted)throw new Error('cancelled');
    if(failure)throw failure;
    if(fallbackReason){engine.log(task,`服务器分段响应无法可靠验证（${fallbackReason}），已安全切换为单连接下载；原缓存保留至成品成功`);return false;}
    update(true);
    const out=await fsp.open(file,'w');
    try{
      for(let index=0;index<parts;index++){
        if(offsets[index]!==length(index))throw new Error('分块未完成，未保存成品。');
        let copied=0;
        if(length(index)<=8*1024*1024){const chunk=await fsp.readFile(partPath(index));signal.throwIfAborted();await writeAll(out,chunk);copied=chunk.length;}
        else for await(const chunk of fs.createReadStream(partPath(index),{highWaterMark:1024*1024})){signal.throwIfAborted();await writeAll(out,chunk);copied+=chunk.length;}
        if(copied!==length(index))throw new Error('缓存长度变化，未保存成品。');
      }
    }finally{await out.close();}
    if((await fsp.stat(file)).size!==total)throw new Error('文件总长度校验失败，未生成成品。');
    await fsp.rm(dir,{recursive:true,force:true});
    return true;
  }finally{
    clearInterval(growth);update(true);
    engine.log(task,`文件传输统计；网络接收=${wireBytes} B；新增有效=${downloaded()-initial} B；有效缓存=${downloaded()} B；请求=${requests}；重试=${retries}；排队累计=${queuedMs} ms；连接峰值目标=${peakLimit}`);
  }
}
