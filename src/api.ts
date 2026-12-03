import type { Snapshot, Settings } from './types';
import {TERMS_VERSION} from '../shared/usage-terms.mjs';
import {normalizeSourceRule,sourceRuleKey} from '../electron/source-pages.mjs';
import {isLanguage,resolveLanguage} from '../shared/i18n.mjs';
const defaultSettings:Settings={saveDir:'',cacheDir:'',concurrentTasks:10,threads:0,globalConnections:0,networkMode:'system',closeBehavior:'tray',collision:'rename',retries:5,timeout:30,speedLimit:0,quality:'best',output:'mp4',transcode:false,cleanup:true,autoStart:true,autoResume:false,notifications:true,autoCheckUpdates:true,theme:'system',pageSize:25,proxy:'',userAgent:'Mozilla/5.0',allowLocalNetwork:false};
const empty:Snapshot={tasks:[],settings:defaultSettings,sourcePages:[],consent:{required:true,version:TERMS_VERSION,acceptedAt:null},desktop:false,version:'0.1.2'};
const previewKey='nuvylen-preview-v1',legacyPreviewKey='liuguang-preview-v1';
let preview:Snapshot;try{preview=JSON.parse(localStorage.getItem(previewKey)||localStorage.getItem(legacyPreviewKey)||'null')||empty;}catch{preview=empty;}
function savePreview(){localStorage.setItem(previewKey,JSON.stringify(preview));localStorage.removeItem(legacyPreviewKey);}
preview={...preview,sourcePages:preview.sourcePages||[],settings:{...defaultSettings,...preview.settings}};
export async function call<T=any>(name:string,...args:any[]):Promise<T>{
  if(window.desktop){const response=await window.desktop[name](...args);if(!response.ok)throw new Error(response.error);return response.value;}
  if(name==='snapshot')return preview as T;
  if(name==='saveLanguage'){
    if(!isLanguage(args[0]))throw new Error('界面语言无效');
    const preferredLanguages=[...navigator.languages];
    preview={...preview,language:{preference:args[0],resolved:resolveLanguage(args[0],preferredLanguages),preferredLanguages}};
    savePreview();return preview.language as T;
  }
  if(name==='saveSettings'){preview={...preview,settings:args[0]};savePreview();return preview.settings as T;}
  if(name==='acceptTerms'){if(!args[0]?.accepted||!args[0]?.readToEnd||args[0]?.version!==TERMS_VERSION)throw new Error('请先阅读并同意声明');preview={...preview,consent:{required:false,version:TERMS_VERSION,acceptedAt:new Date().toISOString()}};savePreview();return preview.consent as T;}
  if(name==='saveSourceRule'){
    const rule=normalizeSourceRule(args[0].rule),old=args[0].previous;
    if(preview.sourcePages.some(item=>sourceRuleKey(item)===sourceRuleKey(rule)&&(!old||sourceRuleKey(old)!==sourceRuleKey(rule))))throw new Error('该匹配范围已存在');
    preview={...preview,sourcePages:[...preview.sourcePages.filter(item=>!old||sourceRuleKey(item)!==sourceRuleKey(old)),rule]};
    savePreview();return rule as T;
  }
  if(name==='deleteSourceRules'||name==='clearSourceRules'){
    const keys=new Set<string>((args[0]||[]).map(sourceRuleKey));preview={...preview,sourcePages:name==='clearSourceRules'?[]:preview.sourcePages.filter(item=>!keys.has(sourceRuleKey(item)))};savePreview();return undefined as T;
  }
  if(name==='forgetSourcePage'){
    preview={...preview,sourcePages:preview.sourcePages.filter(rule=>rule.origin!==args[0].origin||rule.directory!==args[0].directory)};
    savePreview();
    return undefined as T;
  }
  throw new Error('此操作需要桌面版。网页预览可查看界面与编辑设置，不会执行真实下载或访问本地文件。');
}
export function subscribe(fn:()=>void){return window.desktop?.onChange(fn)||(()=>{});}
