import hans from './locales/zh-Hans.json' with {type:'json'};
import hant from './locales/zh-Hant.json' with {type:'json'};
import en from './locales/en.json' with {type:'json'};
import ja from './locales/ja.json' with {type:'json'};
import ko from './locales/ko.json' with {type:'json'};
import es from './locales/es.json' with {type:'json'};
import pt from './locales/pt-BR.json' with {type:'json'};
import fr from './locales/fr.json' with {type:'json'};
import de from './locales/de.json' with {type:'json'};

// Self names remain readable after an accidental language selection. No flags:
// language and country are different preferences.
export const languages=Object.freeze([
 {id:'zh-Hans',name:'简体中文',electron:'zh-CN'},
 {id:'zh-Hant',name:'繁體中文',electron:'zh-TW'},
 {id:'en',name:'English',electron:'en-US'},
 {id:'ja',name:'日本語',electron:'ja'},
 {id:'ko',name:'한국어',electron:'ko'},
 {id:'es',name:'Español',electron:'es'},
 {id:'pt-BR',name:'Português',electron:'pt-BR'},
 {id:'fr',name:'Français',electron:'fr'},
 {id:'de',name:'Deutsch',electron:'de'},
]);
export const catalogs=Object.freeze({'zh-Hans':hans,'zh-Hant':hant,en,ja,ko,es,'pt-BR':pt,fr,de});
export const isLanguage=value=>value==='system'||Object.hasOwn(catalogs,value);
export function matchLanguage(value){
 const parts=String(value||'').replace(/_/g,'-').toLowerCase().split('-'),base=parts[0];
 if(base==='zh'){
  // An explicit script overrides a region (e.g. zh-Hans-HK).
  if(parts.includes('hant'))return 'zh-Hant';
  if(parts.includes('hans'))return 'zh-Hans';
  return parts.some(p=>['tw','hk','mo'].includes(p))?'zh-Hant':'zh-Hans';
 }
 if(base==='pt')return 'pt-BR';
 return Object.hasOwn(catalogs,base)?base:null;
}
export function resolveLanguage(preference='system',preferred=[]){
 if(preference!=='system'&&isLanguage(preference))return preference;
 for(const item of preferred){const match=matchLanguage(item);if(match)return match;}
 return 'en';
}
let current='en';
const numbers=new Map(),plurals=new Map();
function numberFormatter(locale){
 if(!numbers.has(locale))numbers.set(locale,new Intl.NumberFormat(locale));
 return numbers.get(locale);
}
function pluralRule(locale){
 if(!plurals.has(locale))plurals.set(locale,new Intl.PluralRules(locale));
 return plurals.get(locale);
}
export function setLocale(value){current=Object.hasOwn(catalogs,value)?value:'en';}
export function getLocale(){return current;}
export function t(key,values=[],locale=current){
 const single=typeof values[0]==='number'&&pluralRule(locale).select(values[0])==='one';
 const variant=single&&Object.hasOwn(catalogs[locale]||en,key+'#one')?key+'#one':key;
 const template=catalogs[locale]?.[variant]??en[variant]??String(key??'');
 // One pass: a filename containing "{1}" must remain literal.
 return template.replace(/\{(\d+)\}/g,(token,index)=>index<values.length?(typeof values[index]==='number'?numberFormatter(locale).format(values[index]):String(values[index]??'')):token);
}
const patterns=Object.keys(hans).filter(key=>/\{\d+\}/.test(key)).map(key=>{
 const chunks=key.split(/(\{\d+\})/);
 const indexes=[];const expression=chunks.map(chunk=>{
  if(/^\{\d+\}$/.test(chunk)){indexes.push(Number(chunk.slice(1,-1)));return '([\\s\\S]+?)';}
  return chunk.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 }).join('');
 return {key,indexes,pattern:new RegExp('^'+expression+'$')};
});
// Only app-owned message templates are translated. Never call this on paths,
// filenames, URLs, cookies or content returned by a download server.
export function message(value,locale=current){
 const text=String(value??'');
 if(Object.hasOwn(hans,text))return t(text,[],locale);
 for(const item of patterns){const match=item.pattern.exec(text);if(match){const args=[];item.indexes.forEach((index,i)=>args[index]=match[i+1]);return t(item.key,args,locale);}}
 return text;
}
export function localizeError(value,locale=current){
 const text=String(value??''),translated=message(text,locale);
 if(translated!==text||Object.hasOwn(hans,text)||patterns.some(item=>item.pattern.test(text)))return translated;
 // Setup failures keep an actionable app-owned first line visible; raw
 // network diagnostics below it remain available in the disclosure.
 const first=text.split('\n',1)[0],firstTranslated=message(first,locale);
 if(first!==text&&(firstTranslated!==first||Object.hasOwn(hans,first)||patterns.some(item=>item.pattern.test(first))))return firstTranslated;
 let key='操作未完成，请重试。详细信息可用于问题反馈。';
 if(/ENOSPC|空间/.test(text))key='磁盘空间不足';
 else if(/EACCES|EPERM|权限|归属|凭据加密/.test(text))key='无法访问本地文件，请检查权限和保存位置。';
 else if(/组件|恢复数据/.test(text))key='程序不完整';
 else if(/代理/.test(text))key='代理不可用';
 else if(/过期/.test(text))key='下载链接已过期';
 else if(/403|拒绝访问/.test(text))key='服务器拒绝访问';
 else if(/401|登录|授权/.test(text))key='需要有效授权';
 else if(/404|410|重定向|视频中转/.test(text))key='下载地址暂时不可用';
 else if(/DRM|加密|直播|保护/.test(text))key='资源暂不支持';
 else if(/同一|清单.*变化|清单.*改变/.test(text))key='无法确认是同一文件';
 else if(/同名|重名/.test(text))key='保存位置有同名文件';
 else if(/timeout|timed out|fetch failed|ECONN|ERR_|超时|无数据|连接|HTTP/.test(text))key='网络连接失败';
 else if(/未返回|不是有效|网页|空内容/.test(text))key='服务器未返回所需文件';
 return t(key,[],locale);
}
export const dateTime=(value,locale=current)=>new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
export const formatNumber=(value,options={},locale=current)=>new Intl.NumberFormat(locale,options).format(value);
