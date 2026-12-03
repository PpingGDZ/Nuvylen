// Expiry affects each new HTTP request. Keep an already admitted response
// streaming, and never try to manufacture or extend a server signature.
export function azureSas(value){
  try{
    const url=new URL(value),expiry=Date.parse(url.searchParams.get('se')||'');
    if(url.protocol!=='https:'||!/(?:^|\.)blob\.core\.windows\.net$/i.test(url.hostname)||
      !url.searchParams.get('sig')||!url.searchParams.get('sv')||!Number.isFinite(expiry))return null;
    return {url,expiry};
  }catch{return null;}
}

export function sourceHttpError(response,value){
  const status=response?.status,sas=azureSas(value);
  const serverTime=Date.parse(response?.headers.get('date')||'');
  const expired=status===403&&sas&&Number.isFinite(serverTime)&&sas.expiry<=serverTime;
  return Object.assign(new Error(expired?
    '下载链接的临时授权已过期（403）。已有缓存已保留，请从原下载网页重新获取地址，再使用「替换链接并继续」。':
    status===403?'服务器拒绝访问（403）。请检查授权信息，或从原网站重新获取下载地址并替换链接。':
    status===401?'资源需要登录授权，请更新链接或请求信息。':
    status===404||status===410?`资源已失效或不存在（HTTP ${status}），请重新获取下载链接。`:
    `文件下载失败（HTTP ${status||'未知'}）`),{status,...(expired?{code:'SOURCE_LINK_EXPIRED'}:{})});
}

export const strongValidator=value=>typeof value==='string'&&/^"[^"\r\n]*"$/.test(value);
// Query changes are accepted only for recognized Azure authentication fields.
// Resource selectors, snapshots, response overrides, path and origin must match.
// Caller must additionally verify a strong ETag and the exact file length.
export function sameResumeUrl(previous,current){
  if(previous===current)return true;
  const a=azureSas(previous),b=azureSas(current);
  if(!a||!b||a.url.origin!==b.url.origin||a.url.pathname!==b.url.pathname)return false;
  const authentication=new Set(['sig','se','st','ske','skt','skv','sv','skoid','sktid']);
  const selectors=url=>JSON.stringify([...url.searchParams].filter(([key])=>!authentication.has(key))
    .sort(([ka,va],[kb,vb])=>ka.localeCompare(kb)||va.localeCompare(vb)));
  return selectors(a.url)===selectors(b.url);
}

export function sameFileIdentity(previous,current){
  return Boolean(previous&&current&&previous.total===current.total&&previous.validator===current.validator&&
    (previous.url===current.url||strongValidator(current.validator)&&sameResumeUrl(previous.url,current.url)));
}

// Plan all outstanding bytes before starting an expiring transfer. A partially
// filled block can share its response with the following empty blocks. Never
// split one durable block between workers.
export function planSignedRanges(offsets,chunkSize,total,connections){
  const ranges=[];
  let missingBytes=0;
  for(let index=0;index<offsets.length;index++){
    const end=Math.min(total,(index+1)*chunkSize)-1,start=index*chunkSize+offsets[index];
    if(start>end)continue;
    missingBytes+=end-start+1;
    const previous=ranges.at(-1);
    if(previous&&previous.end+1===start){previous.last=index;previous.end=end;}
    else ranges.push({index,last:index,start,end});
  }
  const limit=Math.max(1,Math.trunc(connections));
  // Small cached islands can be crossed without writing them again. Bound this
  // traffic to 1% of the missing data and at most 8 MiB; large cached gaps remain
  // separate requests instead of silently downloading the file again.
  const budget=Math.min(8*1024*1024,Math.floor(missingBytes/100));
  let bridgedBytes=0;
  while(ranges.length>limit){
    let best=-1,gap=Infinity;
    for(let i=1;i<ranges.length;i++){
      const size=ranges[i].start-ranges[i-1].end-1;
      if(size<gap){gap=size;best=i;}
    }
    if(best<0||bridgedBytes+gap>budget)break;
    ranges[best-1]={...ranges[best-1],last:ranges[best].last,end:ranges[best].end};
    ranges.splice(best,1);bridgedBytes+=gap;
  }
  // Use the available connections even when the missing data is one long run.
  // Balance at block boundaries so no two responses can append to one file.
  while(ranges.length<limit){
    let best=-1,size=0;
    for(let i=0;i<ranges.length;i++){
      const range=ranges[i],bytes=range.end-range.start+1;
      if(range.last>range.index&&bytes>size){best=i;size=bytes;}
    }
    if(best<0)break;
    const range=ranges[best];
    const split=Math.max(range.index+1,Math.min(range.last,Math.round((range.start+range.end+1)/2/chunkSize)));
    const boundary=split*chunkSize;
    ranges.splice(best,1,{...range,last:split-1,end:boundary-1},
      {index:split,last:range.last,start:boundary,end:range.end});
  }
  return {ranges,missingBytes,bridgedBytes,waves:Math.ceil(ranges.length/limit)};
}
