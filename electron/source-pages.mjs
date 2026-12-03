// Only source-page inputs accept shorthand. Download task URLs keep their
// original query/signature and go through the normal download URL validator.
export function normalizeSourceUrl(value){
  if(typeof value!=='string'||!value.trim()||value.length>16000||/[\x00-\x1f\x7f]/.test(value))throw new Error('请输入有效的网站网址，可省略 https://。');
  let text=value.trim();
  if(text.startsWith('//'))text='https:'+text;
  else if(!/^https?:\/\//i.test(text)){
    if(/^[a-z][a-z\d+.-]*:/i.test(text)&&!/^[^/:]+:\d+(?:[/?#]|$)/.test(text))throw new Error('请输入有效的网站网址，可省略 https://。');
    text='https://'+text;
  }
  let url;try{url=new URL(text);}catch{throw new Error('请输入有效的网站网址，可省略 https://。');}
  if(!['http:','https:'].includes(url.protocol)||!url.hostname||url.username||url.password||url.href.length>16000)throw new Error('请输入有效的网站网址，可省略 https://。');
  url.hash='';
  return url.href;
}

export function sourceScope(value){
  try{
    const url=new URL(value);
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password)return null;
    return {origin:url.origin,directory:url.pathname.slice(0,url.pathname.lastIndexOf('/')+1)};
  }catch{return null;}
}

export function matchSourcePage(rules,value){
  const scope=sourceScope(value);
  if(!scope)return undefined;
  return rules
    .filter(rule=>rule.origin===scope.origin&&scope.directory.startsWith(rule.directory))
    .sort((a,b)=>b.directory.length-a.directory.length)[0];
}

export function sourceRuleKey(rule){return JSON.stringify([rule.origin,rule.directory]);}
export function sourceRuleFromInput({downloadUrl,referer,mode='auto',directory='/'}){
  const website=normalizeSourceUrl(referer);
  let scope;
  try{scope=sourceScope(normalizeSourceUrl(downloadUrl));}catch{}
  if(!scope)throw new Error('请粘贴嗅探到的完整下载链接。');
  if(!['auto','host','directory','custom'].includes(mode))throw new Error('来源页匹配范围无效');
  const homepage=new URL(website).pathname==='/'&&!new URL(website).search;
  return normalizeSourceRule({
    origin:scope.origin,
    directory:mode==='custom'?directory:mode==='host'||(mode==='auto'&&homepage)?'/':scope.directory,
    referer:website,
  });
}

export function sourceRuleConflict(rules,rule){
  return rules.find(item=>sourceRuleKey(item)===sourceRuleKey(rule)&&item.referer!==rule.referer);
}

export function normalizeSourceRule(input){
  if(!input||typeof input.origin!=='string'||typeof input.directory!=='string')throw new Error('来源页匹配范围无效');
  let origin;try{origin=new URL(input.origin);}catch{throw new Error('请填写完整的下载域名');}
  if(!['http:','https:'].includes(origin.protocol)||origin.username||origin.password||origin.href!==origin.origin+'/')throw new Error('下载域名只能包含协议、域名和端口');
  const directory=input.directory;
  if(directory.length>2000||!directory.startsWith('/')||!directory.endsWith('/')||/[?#\\\x00-\x20]/.test(directory)||new URL(directory,origin).origin!==origin.origin||new URL(directory,origin).pathname!==directory)throw new Error('匹配路径应以 / 开始和结束，不包含参数');
  let referer;try{referer=new URL(normalizeSourceUrl(input.referer));}catch{throw new Error('请输入有效的网站网址，可省略 https://。');}
  if(!['http:','https:'].includes(referer.protocol)||referer.username||referer.password||referer.href.length>16000)throw new Error('来源页网址无效');
  referer.hash='';return {origin:origin.origin,directory,referer:referer.href};
}
