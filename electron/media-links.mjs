// This site's v3 MP4 envelope publishes one URL or an ordered mirror list.
// Only parse that exact format; arbitrary URLs and other 403s keep normal handling.
export function mediaLinkCandidates(value){
  try{
    const url=new URL(value);
    if(url.protocol!=='https:'||url.hostname!=='media.mkei.cc'||url.port||url.username||url.password)return [];
    const match=url.pathname.match(/^\/mp4\/v3\/([a-f0-9]{20})\/([A-Za-z0-9_-]+={0,2})\/?$/i);
    if(!match||match[2].length>14000)return [];
    const payload=JSON.parse(Buffer.from(match[2],'base64url').toString('utf8'));
    if(payload?.v!==3)return [];
    const sources=typeof payload.u==='string'?[payload.u]:payload.u;
    if(!Array.isArray(sources)||!sources.length||sources.length>8)return [];
    const result=[];
    for(const source of sources){
      if(typeof source!=='string'||source.length>16000)continue;
      try{
        const candidate=new URL(source);
        if(candidate.protocol!=='https:'||candidate.username||candidate.password||candidate.port||candidate.hostname===url.hostname||candidate.hash)continue;
        if(!result.includes(candidate.href))result.push(candidate.href);
      }catch{}
    }
    return result;
  }catch{return [];}
}

export function mediaLinkHeaders(headers){
  const result={};
  for(const [name,value]of new Headers(headers)){
    if(!['cookie','authorization','proxy-authorization','host','range','if-range'].includes(name))result[name]=value;
  }
  return result;
}
