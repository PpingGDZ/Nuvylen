// FIFO admission is shared by tasks on the same host. Queueing has no network
// idle deadline; the caller starts that clock only when its request is admitted.
export class RequestGate {
  constructor(limit){this.limit=limit;this.active=0;this.waiters=[];}
  acquire(signal){
    return new Promise((resolve,reject)=>{
      const waiter={resolve,reject,signal,abort:()=>{
        const index=this.waiters.indexOf(waiter);
        if(index!==-1)this.waiters.splice(index,1);
        reject(signal.reason||new Error('cancelled'));
      }};
      if(signal?.aborted)return waiter.abort();
      signal?.addEventListener('abort',waiter.abort,{once:true});
      this.waiters.push(waiter);this.drain();
    });
  }
  drain(){
    while(this.active<this.limit&&this.waiters.length){
      const waiter=this.waiters.shift();
      waiter.signal?.removeEventListener('abort',waiter.abort);
      this.active++;let released=false;
      waiter.resolve(()=>{if(released)return;released=true;this.active--;this.drain();});
    }
  }
}

// A slot belongs to the entire response body, not just the response headers.
export function holdResponse(response,release,signal){
  if(!response.body){release();return response;}
  let finished=false,reader;
  const finish=()=>{if(finished)return;finished=true;signal?.removeEventListener('abort',abort);release();};
  const abort=()=>{(reader?reader.cancel(signal.reason):response.body.cancel(signal.reason)).catch(()=>{});finish();};
  signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted)abort();
  // Preserve the transport's stream rather than pumping every packet through
  // an additional ReadableStream queue on the main process.
  const body=new Proxy(response.body,{get(target,key){
    if(key===Symbol.asyncIterator||key==='values')return async function*(){
      reader=target.getReader();
      try{while(true){const {done,value}=await reader.read();if(done)break;yield value;}}
      finally{await reader.cancel().catch(()=>{});reader.releaseLock();reader=null;finish();}
    };
    if(key==='cancel')return async reason=>{try{await target.cancel(reason);}finally{finish();}};
    if(key==='getReader')return (...args)=>{
      reader=target.getReader(...args);const current=reader;
      return new Proxy(current,{get(value,property){
        if(property==='read')return async(...args)=>{try{const result=await value.read(...args);if(result.done)finish();return result;}catch(error){finish();throw error;}};
        if(property==='cancel')return async(...args)=>{try{return await value.cancel(...args);}finally{finish();}};
        const method=Reflect.get(value,property,value);return typeof method==='function'?method.bind(value):method;
      }});
    };
    const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
  }});
  return new Proxy(response,{get(target,key){
    if(key==='body')return body;
    if(['text','json','arrayBuffer','bytes','blob','formData'].includes(key))return async(...args)=>{try{return await target[key](...args);}finally{finish();}};
    const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
  }});
}

export function idleWatchdog(timeoutSeconds,signals=[]){
  const controller=new AbortController();let timer,timedOut=false;
  const reset=()=>{clearTimeout(timer);if(controller.signal.aborted)return;timer=setTimeout(()=>{timedOut=true;controller.abort(new Error(`连续 ${timeoutSeconds} 秒没有收到数据`));},timeoutSeconds*1000);};
  const pause=()=>clearTimeout(timer);reset();
  return{signal:AbortSignal.any([...signals,controller.signal]),reset,pause,close:pause,get timedOut(){return timedOut;}};
}

export async function writeAll(fd,chunk){
  let offset=0;
  while(offset<chunk.length){const {bytesWritten}=await fd.write(chunk,offset,chunk.length-offset);if(!bytesWritten)throw new Error('文件写入未能继续，请检查磁盘空间。');offset+=bytesWritten;}
}

export function retryDelay(ms,signal){
  return new Promise((resolve,reject)=>{
    if(signal.aborted)return reject(signal.reason||new Error('cancelled'));
    const done=()=>{signal.removeEventListener('abort',abort);resolve();};
    const timer=setTimeout(done,ms);
    const abort=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);reject(signal.reason||new Error('cancelled'));};
    signal.addEventListener('abort',abort,{once:true});
  });
}

export function retryAfterMs(headers,fallback){
  const value=headers.get('retry-after');
  if(!value)return fallback;
  const duration=/^\d+(?:\.\d+)?$/.test(value)?Number(value)*1000:Date.parse(value)-Date.now();
  return Number.isFinite(duration)?Math.max(0,Math.min(300000,duration)):fallback;
}

// Keep useful socket/HTTP evidence without copying URLs, headers, cookies or
// transport messages that may contain signed credentials into diagnostic logs.
export function transferFailureReason(error,timedOut=false){
  const reasons=timedOut?['空闲超时']:[];
  const seen=new Set();
  for(let current=error;current&&!seen.has(current)&&seen.size<6;current=current.cause){
    seen.add(current);
    if(/^[A-Z][A-Z0-9_]{1,63}$/.test(current.code||''))reasons.push(current.code);
    const chromium=/\bnet::(ERR_[A-Z0-9_]{1,63})\b/.exec(current.message||'');
    if(chromium)reasons.push(chromium[1]);
    if(Number.isInteger(current.status))reasons.push(`HTTP ${current.status}`);
    if(current.message==='分块数据提前结束')reasons.push('响应提前结束');
  }
  return [...new Set(reasons)].join(' / ')||'连接或数据流异常（底层未提供错误码）';
}
