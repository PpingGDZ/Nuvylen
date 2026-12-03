import dns from 'node:dns/promises';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { fetch, ProxyAgent, Agent } from 'undici';
import { httpUrl } from './core.mjs';
import {RequestGate,holdResponse,retryDelay,retryAfterMs} from './transfer-control.mjs';
import {mediaLinkCandidates,mediaLinkHeaders} from './media-links.mjs';
import {assertSourceBody,hasMp4Header} from './source-response.mjs';
import {assertPublicRecords,guardedLookup,validateHostRecords} from './network-policy.mjs';
import {sourceHttpError} from './signed-download.mjs';
const proxies=new Map();
// Independent HTTP/1.1 sockets for file ranges; do not change the HLS inspector
// or the browser's proxy/TLS behavior. Keep the connection pool across requests.
const fileAgent=new Agent({allowH2:false,connections:16,autoSelectFamily:true});
const compatibilityAgent=new Agent({connections:16,autoSelectFamily:true});
const publicFileAgent=new Agent({allowH2:false,connections:16,autoSelectFamily:true,connect:{lookup:guardedLookup()}});
const publicCompatibilityAgent=new Agent({connections:16,autoSelectFamily:true,connect:{lookup:guardedLookup()}});
const publicInspectAgent=new Agent({autoSelectFamily:true,connect:{lookup:guardedLookup()}});
const gates=new WeakMap();
function fileGate(owner,url,limit){
  let hosts=gates.get(owner);if(!hosts){hosts=new Map();gates.set(owner,hosts);}
  const key=new URL(url).origin;
  if(!hosts.has(key))hosts.set(key,new RequestGate(limit));
  return hosts.get(key);
}
function proxyDispatcher(proxy){
  if(!proxies.has(proxy))proxies.set(proxy,new ProxyAgent(proxy));
  return proxies.get(proxy);
}

async function systemDispatcher(session,url){
  // Chromium blocks a caller-supplied Referer. Resolve the route in Chromium
  // and send requests that need this header through the matching dispatcher.
  const [route]=String(await session.resolveProxy(url)).split(';');
  const entry=route.trim();
  if(/^DIRECT$/i.test(entry))return undefined;
  const match=entry.match(/^(PROXY|HTTP|HTTPS|SOCKS5)\s+([^\s]+)$/i);
  if(!match)throw new Error('当前系统代理路线无法附带来源页面，请使用直连或填写指定代理。');
  const protocol={PROXY:'http',HTTP:'http',HTTPS:'https',SOCKS5:'socks5'}[match[1].toUpperCase()];
  return proxyDispatcher(`${protocol}://${match[2]}`);
}

export async function resourceFetch(url,settings,options={}) {
  const {fileTransfer=false,onQueued,onDispatch,...request}=options;
  let dispatcher,release,chromium=false;
  try {
    if(fileTransfer)onQueued?.();
    if(settings.networkMode==='system'){
      const headers=new Headers(options.headers);
      if(fileTransfer){
        const route=String(await settings.systemSession.resolveProxy(url)).trim();
        if(/^DIRECT$/i.test(route)&&!settings.fileCompatibility)dispatcher=settings.allowLocalNetwork?fileAgent:publicFileAgent;
        else if(!headers.has('referer'))chromium=true;
        else dispatcher=await systemDispatcher(settings.systemSession,url);
      }else{
        if(!headers.has('referer'))return await settings.systemSession.fetch(url,{...request,cache:'no-store',bypassCustomProtocolHandlers:true});
        dispatcher=await systemDispatcher(settings.systemSession,url);
      }
    }else if(settings.networkMode==='custom'&&settings.proxy)dispatcher=proxyDispatcher(settings.proxy);
    if(fileTransfer){
      if(!dispatcher&&!chromium)dispatcher=settings.fileCompatibility?
        (settings.allowLocalNetwork?compatibilityAgent:publicCompatibilityAgent):(settings.allowLocalNetwork?fileAgent:publicFileAgent);
      release=await fileGate(chromium?settings.systemSession:dispatcher,url,chromium?6:16).acquire(request.signal);
      request.signal?.throwIfAborted();onDispatch?.();
    }
    if(!dispatcher&&!chromium&&!settings.allowLocalNetwork)dispatcher=publicInspectAgent;
    if(!chromium&&!settings.allowLocalNetwork&&[publicFileAgent,publicCompatibilityAgent,publicInspectAgent].includes(dispatcher)){
      const host=new URL(url).hostname.replace(/^\[|\]$/g,'');
      if(net.isIP(host))assertPublicRecords([{address:host}]);
    }
    const response=chromium?await settings.systemSession.fetch(url,{...request,cache:'no-store',bypassCustomProtocolHandlers:true}):await fetch(url,{...request,...(dispatcher?{dispatcher}:{})});
    return release?holdResponse(response,release,request.signal):response;
  }catch(error){
    release?.();
    const reason=`${error.message} ${error.cause?.message||''} ${error.cause?.code||''}`;
    if(!options.signal?.aborted&&(/ERR_(PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED|NO_SUPPORTED_PROXIES|PROXY_AUTH_REQUESTED)/i.test(reason)||
      (dispatcher instanceof ProxyAgent&&/ECONNREFUSED|UND_ERR_CONNECT_TIMEOUT|HTTP Tunneling/i.test(reason)))){
      throw new Error('代理不可用。请检查代理软件，或选择「本次直连重试」。',{cause:error});
    }
    throw error;
  }
}
const publicHeaders=new Set(['user-agent','accept','accept-encoding','accept-language','referer','origin','range','if-range','cache-control','pragma','connection']);
export async function resourceFetchRedirects(value,settings,options={},onResponse=()=>{}){
  return followRedirects(value,settings,options,onResponse,value=>guardResourceUrl(value,settings));
}
async function guardResourceUrl(value,settings){
  let allowProxyFakeIp=false;
  if(settings.networkMode==='custom'&&settings.proxy)allowProxyFakeIp=true;
  else if(settings.networkMode==='system'&&typeof settings.systemSession?.resolveProxy==='function'){
    const route=String(await settings.systemSession.resolveProxy(value)).split(';')[0].trim();
    allowProxyFakeIp=/^(?:PROXY|HTTP|HTTPS|SOCKS5?)\s+\S+$/i.test(route);
  }
  return guardUrl(value,settings.allowLocalNetwork,{allowProxyFakeIp});
}
async function followRedirects(value,settings,options,onResponse,guard){
  let target=await guard(value);
  let headers=new Headers(options.headers||{});
  const visited=new Set();
  for(let hop=0;hop<10;hop++){
    options.signal?.throwIfAborted();
    if(visited.has(target))throw Object.assign(new Error('下载地址出现循环重定向，请重新获取下载链接。'),{code:'SOURCE_REDIRECT_LOOP'});
    visited.add(target);
    const response=await resourceFetch(target,settings,{...options,headers,redirect:'manual'});
    onResponse(response);
    if(![301,302,303,307,308].includes(response.status))return{response,url:target,headers};
    const location=response.headers.get('location');
    await response.body?.cancel();
    if(!location)throw new Error(`下载重定向缺少目标地址（HTTP ${response.status}）`);
    const next=await guard(new URL(location,target).href);
    if(new URL(target).protocol==='https:'&&new URL(next).protocol!=='https:')throw new Error('下载地址跳转到了未加密连接，已停止以保护请求信息。');
    if(new URL(next).origin!==new URL(target).origin){
      for(const name of [...headers.keys()])if(!publicHeaders.has(name.toLowerCase()))headers.delete(name);
    }
    target=next;
  }
  throw new Error('下载地址重定向次数过多。');
}

const transientStatus=status=>[408,425,429,500,502,503,504].includes(status);
function manifestPrefix(data){const text=Buffer.from(data).toString('utf8',0,8192).trimStart();return text.startsWith('#EXTM3U')||/<(?:MPD|SmoothStreamingMedia)[\s>]/i.test(text);}
function transientConnection(error){
  const code=error?.cause?.code||error?.code||'';
  return error?.name==='TimeoutError'||/^(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|UND_ERR_(?:CONNECT_TIMEOUT|HEADERS_TIMEOUT|BODY_TIMEOUT|SOCKET))$/.test(code)||/net::ERR_(?:CONNECTION_RESET|CONNECTION_CLOSED|CONNECTION_TIMED_OUT|TIMED_OUT|EMPTY_RESPONSE|NETWORK_CHANGED)\b/.test(error?.message||'');
}
async function inspectResponse(value,settings,headers,signal,guard){
  const attempts=Math.min(2,Math.max(0,Math.trunc(settings.retries??2)));
  for(let attempt=0;attempt<=attempts;attempt++){
    signal?.throwIfAborted();
    const timeout=AbortSignal.timeout(Math.max(1,settings.timeout||30)*1000);
    const requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
    let opened,wait;
    try{
      opened=await followRedirects(value,settings,{headers,signal:requestSignal},()=>{},guard);
      const res=opened.response;
      if(!res.ok){
        if(attempt<attempts&&transientStatus(res.status)){
          wait=retryAfterMs(res.headers,500*2**attempt);
          // Do not hammer a rate-limited origin or keep a task silently waiting
          // for minutes. The caller can retry after the server's requested wait.
          if(wait>10000)throw Object.assign(new Error(`服务器要求稍后重试（HTTP ${res.status}，约 ${Math.ceil(wait/1000)} 秒）。`),{status:res.status,code:'SOURCE_RETRY_LATER'});
        }else return {...opened,data:null};
      }else{
        const contentType=res.headers.get('content-type')||'';
        const reader=res.body?.getReader(),chunks=[];let received=0;
        const manifestHint=/mpegurl|dash\+xml|vnd\.ms-sstr/i.test(contentType)||/\.(m3u8|mpd|ism)(?:[?/]|$)/i.test(opened.url);
        if(reader)try{
          while(received<1024*1024){
            requestSignal.throwIfAborted();
            const {done,value}=await reader.read();if(done)break;
            const chunk=value.subarray(0,1024*1024-received);chunks.push(chunk);received+=chunk.length;
            if(!manifestHint&&received>=8192){
              const prefix=Buffer.concat(chunks,received);
              if(!manifestPrefix(prefix)){chunks.length=0;chunks.push(Buffer.from(prefix.subarray(0,8192)));received=8192;break;}
            }
          }
        }finally{await reader.cancel().catch(()=>{});}
        const data=Buffer.concat(chunks,received);
        if(received>=1024*1024&&(manifestHint||manifestPrefix(data)))throw Object.assign(new Error('播放清单超过本版本的 1 MB 安全上限'),{code:'SOURCE_MANIFEST_LIMIT'});
        return {...opened,data};
      }
    }catch(error){
      if(signal?.aborted)throw signal.reason||error;
      if(attempt>=attempts||!transientConnection(error))throw error;
      wait=500*2**attempt;
    }finally{await opened?.response.body?.cancel().catch(()=>{});}
    settings.onInspectEvent?.(`源解析临时故障，准备第 ${attempt+1}/${attempts} 次重试；HTTP=${opened?.response.status||'连接中断'}；等待=${wait} ms`);
    await retryDelay(wait,signal||new AbortController().signal);
  }
}

async function inspectMediaFallback(target,settings,requestHeaders,signal,depth,lookups,cause){
  const candidates=mediaLinkCandidates(target);
  if(!candidates.length)throw cause;
  const downloadHeaders=mediaLinkHeaders(requestHeaders),attempts=[];
  const deadline=AbortSignal.timeout(60000),budget=signal?AbortSignal.any([signal,deadline]):deadline;
  for(const candidate of candidates){
    signal?.throwIfAborted();if(deadline.aborted)break;
    try{
      await guardUrl(candidate,false);
      const info=await inspectSource(candidate,{...settings,allowLocalNetwork:false,requireMp4:true},downloadHeaders,budget,depth+1,lookups);
      if(info.kind!=='file'||!info.mp4Verified)throw Object.assign(new Error('媒体格式不符'),{code:'SOURCE_NOT_MP4'});
      settings.onInspectEvent?.(`中转媒体节点验证成功；已检查=${attempts.length+1}；节点=${new URL(candidate).hostname}`);
      return {...info,downloadUrl:candidate,downloadHeaders,resolvedFrom:new URL(target).hostname};
    }catch(error){
      if(signal?.aborted)throw signal.reason||error;
      const reason=error.status?`HTTP ${error.status}`:error.code||'连接或格式验证失败';
      attempts.push(`${new URL(candidate).hostname}: ${reason}`);
      settings.onInspectEvent?.(`中转媒体节点不可用；${attempts.at(-1)}`);
    }
  }
  throw new Error(`视频中转地址不可用，已检查 ${attempts.length} 个原始媒体地址，均暂时不可用${deadline.aborted?'（检查已超时）':''}。请重新获取视频链接后重试。${attempts.length?' 节点结果：'+attempts.join('；'):''}`,{cause});
}
export async function guardUrl(value, allowLocalNetwork=false,options={}) {
  const u=new URL(httpUrl(value)); const host=u.hostname.replace(/^\[|\]$/g,'');
  if(!allowLocalNetwork) {
    const records=net.isIP(host)?[{address:host}]:await dns.lookup(host,{all:true});
    await validateHostRecords(host,records,options);
  }
  return u.href;
}
export async function inspectSource(value,settings,headers={},signal,depth=0,lookups=new Map()) {
  if(depth>3)throw new Error('播放清单嵌套过深');
  const guard=async value=>{
    const url=new URL(httpUrl(value));
    if(!lookups.has(url.hostname))lookups.set(url.hostname,guardResourceUrl(url.href,settings));
    await lookups.get(url.hostname);
    return url.href;
  };
  const initial=await guard(value);
  const initialHeaders=new Headers({'User-Agent':settings.userAgent,'Accept-Encoding':'identity'});
  for(const [name,value]of new Headers(headers))initialHeaders.set(name,value);
  // A parent fingerprint is local metadata, never an outbound HTTP header.
  initialHeaders.delete('__childFingerprint');
  let opened;
  try{opened=await inspectResponse(initial,settings,initialHeaders,signal,guard);}
  catch(error){
    if(signal?.aborted)throw error;
    if(transientConnection(error))return inspectMediaFallback(initial,settings,initialHeaders,signal,depth,lookups,error);
    throw error;
  }
  const {response:res,url:target,data}=opened;
  const requestHeaders=Object.fromEntries(opened.headers);
  if(!res || !res.ok){
    const error=sourceHttpError(res,target);
    if([403,404,410,408,429,500,502,503,504].includes(res?.status))return inspectMediaFallback(target,settings,requestHeaders,signal,depth,lookups,error);
    throw error;
  }
  const contentType=res.headers.get('content-type') || '';
  // Fetch decodes HTTP content codings; Content-Length then counts wire bytes,
  // not the decoded file. Such a response cannot define a byte-range layout.
  const contentEncoded=Boolean(res.headers.get('content-encoding')&&!/^identity$/i.test(res.headers.get('content-encoding').trim()));
  const length=contentEncoded?0:Number(res.headers.get('content-length'))||0;
  const disposition=res.headers.get('content-disposition')||'';
  let fileName='';
  const extended=disposition.match(/filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i)?.[1]?.trim().replace(/^"|"$/g,'');
  const regular=disposition.match(/filename\s*=\s*(?:"((?:\\.|[^"])*)"|([^;]*))/i);
  try{fileName=decodeURIComponent(extended||regular?.[1]?.replace(/\\(.)/g,'$1')||regular?.[2]?.trim()||'');}catch{fileName=extended||regular?.[1]||regular?.[2]?.trim()||'';}
  fileName=fileName.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/[. ]+$/,'').slice(0,180);
  try{assertSourceBody(data,{url:target,fileName,contentType,requireMp4:settings.requireMp4});}
  catch(error){
    if(['SOURCE_ERROR_DOCUMENT','SOURCE_WEB_PAGE'].includes(error.code))return inspectMediaFallback(target,settings,requestHeaders,signal,depth,lookups,error);
    throw error;
  }
  const text=new TextDecoder().decode(data).replace(/^\uFEFF/,'');
  let kind='file'; let duration=0;let live=false;let encrypted=false;const variants=[];
  if(text.trimStart().startsWith('#EXTM3U')) {
    kind='hls'; live=!text.includes('#EXT-X-ENDLIST')&&!text.includes('#EXT-X-STREAM-INF');
    encrypted=/#EXT-X-KEY:(?!METHOD=NONE)/.test(text);
    if(/KEYFORMAT="(?:com\.apple|urn:uuid)|METHOD=SAMPLE-AES/.test(text)) throw new Error('检测到样本加密或 DRM 标记，此版本不支持该资源。');
    for(const m of text.matchAll(/#EXTINF:([\d.]+)/g)) duration+=Number(m[1]);
    const lines=text.split(/\r?\n/);
    for(let i=0;i<lines.length;i++) if(lines[i].startsWith('#EXT-X-STREAM-INF:')) { const resolution=lines[i].match(/RESOLUTION=(\d+x\d+)/)?.[1];const uri=lines.slice(i+1).find(l=>l.trim()&&!l.startsWith('#'));if(uri) variants.push({label:resolution || '自动画质',url:new URL(uri,target).href}); }
    if(live) throw new Error('这是直播清单。当前版本先支持点播下载，直播录制将在后续阶段提供。');
    {
      const checked=new Set();
      for(const m of text.matchAll(/(?:URI="([^"]+)"|^([^#\s][^\r\n]*))/gm)){
        const next=new URL(m[1]||m[2],target);
        httpUrl(next.href);
        if([...new Headers(requestHeaders).keys()].some(name=>!publicHeaders.has(name.toLowerCase()))&&next.origin!==new URL(target).origin)throw new Error('该清单包含跨站资源。为避免泄漏凭据，本版本不向多站点统一发送敏感请求头。');
        if(!checked.has(next.hostname)){await guard(next.href);checked.add(next.hostname);}
      }
    }
    if(variants.length){
      if(variants.length>128)throw new Error('画质数量超过解析上限（128 项）');
      const children=[];
      const requests=new Map();
      for(let i=0;i<variants.length;i+=8){
        const batch=variants.slice(i,i+8).map(({url})=>{
          if(!requests.has(url))requests.set(url,inspectSource(url,settings,requestHeaders,signal,depth+1,lookups));
          return requests.get(url);
        });
        children.push(...await Promise.all(batch));
      }
      duration=Math.max(0,...children.map(c=>c.duration));encrypted=encrypted||children.some(c=>c.encrypted);
      // Include child media lists, not just the master, in resume identity.
      headers={...headers,__childFingerprint:children.map(c=>c.fingerprint).join(':')};
    }
  } else if(/<MPD[\s>]/i.test(text)) {kind='dash';if(/<ContentProtection/i.test(text))throw new Error('该 DASH 清单带有内容保护标记，当前版本不处理加密 DASH。');if(/type="dynamic"/.test(text))throw new Error('当前版本暂不支持直播 DASH。');}
  else if(/<SmoothStreamingMedia/i.test(text)){kind='mss';if(/ProtectionHeader/i.test(text))throw new Error('该资源含内容保护标记，当前版本不支持。');}
  let urlName='';try{urlName=decodeURIComponent(new URL(target).pathname.split('/').filter(Boolean).pop()||'');}catch{urlName=new URL(target).pathname.split('/').filter(Boolean).pop()||'';}
  let title=(fileName||urlName||'下载文件').replace(/\.(m3u8|mpd)$/i,'')||'下载文件';
  const mimeExtensions=new Map([
    ['application/vnd.android.package-archive','apk'],['application/zip','zip'],['application/x-7z-compressed','7z'],['application/x-rar-compressed','rar'],
    ['application/pdf','pdf'],['application/octet-stream','bin'],['application/x-msdownload','exe'],['application/vnd.microsoft.portable-executable','exe'],
    ['application/x-msi','msi'],['application/vnd.ms-excel','xls'],['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','xlsx'],
    ['application/vnd.openxmlformats-officedocument.wordprocessingml.document','docx'],['application/vnd.openxmlformats-officedocument.presentationml.presentation','pptx'],
    ['image/jpeg','jpg'],['image/png','png'],['image/webp','webp'],['image/gif','gif'],['image/svg+xml','svg'],
    ['video/mp4','mp4'],['video/webm','webm'],['video/quicktime','mov'],['video/x-matroska','mkv'],['video/x-msvideo','avi'],['video/mpeg','mpg'],
    ['audio/mpeg','mp3'],['audio/mp4','m4a'],['audio/aac','aac'],['audio/ogg','ogg'],['audio/wav','wav'],['audio/flac','flac'],['text/plain','txt'],['application/json','json']
  ]);
  const mp4Verified=hasMp4Header(data);
  const declaredExtension=(fileName.match(/\.([a-z0-9]{1,12})$/i)?.[1]||urlName.match(/\.([a-z0-9]{1,12})$/i)?.[1]||mimeExtensions.get(contentType.split(';')[0].trim().toLowerCase())||'bin').toLowerCase();
  const extension=mp4Verified&&!/^(mp4|m4a|m4v|mov)$/.test(declaredExtension)?'mp4':declaredExtension;
  if(title.toLowerCase().endsWith(`.${extension}`))title=title.slice(0,-extension.length-1)||'下载文件';
  const fingerprint=kind==='file'?null:createHash('sha256').update(text+(headers.__childFingerprint||'')).digest('hex');
  const etag=res.headers.get('etag');
  const fileValidator=contentEncoded?'':etag&&!/^W\//i.test(etag)?etag:res.headers.get('last-modified')||'';
  return {url:target,kind,duration,encrypted,variants,title,total:kind==='file'?length:0,contentType,fingerprint,fileName,extension,mp4Verified,fileValidator,sourceHeaders:requestHeaders,acceptRanges:!contentEncoded&&/bytes/i.test(res.headers.get('accept-ranges')||'')};
}
