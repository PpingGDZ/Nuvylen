import {t} from './i18n';
import {useState} from 'react';
import {ChevronDown,Folder,LoaderCircle,Search,Upload} from 'lucide-react';
import {call} from './api';
import type {Settings,Snapshot,Source} from './types';
import {matchSourcePage,normalizeSourceUrl,sourceRuleConflict,sourceRuleFromInput,sourceScope} from '../electron/source-pages.mjs';
import type {SourcePageRule,SourceScopeMode} from '../electron/source-pages.mjs';
import {Button,Dialog,Field,ErrorMessage} from './ui';

export default function NewDownload({settings,rules,onClose,onAdded}:{settings:Settings;rules:Snapshot['sourcePages'];onClose:()=>void;onAdded:()=>void}){
 const [urls,setUrls]=useState(''),[name,setName]=useState(''),[folder,setFolder]=useState(settings.saveDir);
 const [advanced,setAdvanced]=useState(false),[referer,setReferer]=useState(''),[edited,setEdited]=useState(false),[cookie,setCookie]=useState(''),[remember,setRemember]=useState(true),[scopeMode,setScopeMode]=useState<SourceScopeMode>('auto'),[sourceAdvanced,setSourceAdvanced]=useState(false);
 const [forgotten,setForgotten]=useState<SourcePageRule[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[parsed,setParsed]=useState<Source|null>(null);
 const links=[...new Set(urls.split(/\r?\n/).map(item=>item.trim()).filter(Boolean))];
 const scope=links.length===1?sourceScope(links[0]):null;
 const available=rules.filter(rule=>!forgotten.some(item=>item.origin===rule.origin&&item.directory===rule.directory));
 const saved=scope?matchSourcePage(available,links[0]):undefined;
 const sourcePage=edited?referer:saved?.referer||'';
 const savedSites=[...new Set(available.filter(rule=>links.some(url=>sourceScope(url)?.origin===rule.origin)).map(rule=>rule.referer))];
 let candidate:SourcePageRule|undefined,conflict=false;
 if(edited&&referer.trim()){
  for(const url of links){try{const rule=sourceRuleFromInput({downloadUrl:url,referer,mode:scopeMode});candidate??=rule;if(sourceRuleConflict(available,rule))conflict=true;}catch{}}
 }
 function requestInfo(){return {headers:{...(edited&&referer.trim()?{Referer:normalizeSourceUrl(referer)}:{}),...(cookie?{Cookie:cookie}:{})},useSavedReferer:!edited};}
 function editWebsite(value:string){setReferer(value);setEdited(true);setParsed(null);setError('');}
 function normalizeWebsite(){if(!edited||!referer.trim())return;try{setReferer(normalizeSourceUrl(referer));}catch{}}
 async function inspect(){
  setBusy(true);setError('');
  try{setParsed(await call<Source>('inspect',{url:links[0],...requestInfo()}));}
  catch(e){setError((e as Error).message);setAdvanced(true);}
  finally{setBusy(false);}
 }
 async function submit(){
  setError('');
   if(!links.length)return setError('请粘贴资源链接。');
  if(links.length>500)return setError('每次最多添加 500 条链接。');
  if(links.some(url=>!sourceScope(url)))return setError('链接格式不正确，请每行填写一个完整的 HTTP 或 HTTPS 地址。');
  setBusy(true);
  try{
   const ids=await call<string[]>('addTasks',{
    items:links.map((url,i)=>({url,title:links.length===1?name:name?`${name} ${String(i+1).padStart(2,'0')}`:undefined})),
    saveDir:folder,startNow:settings.autoStart,...requestInfo(),
    rememberSourcePage:edited&&referer.trim()&&remember?scopeMode:undefined,
   });
   if(!ids.length)setError('链接已在未完成的任务中。');else onAdded();
  }catch(e){setError((e as Error).message);}
  finally{setBusy(false);}
 }
 return <Dialog title={t("新建下载")} onClose={onClose} busy={busy}>
  <form onSubmit={e=>{e.preventDefault();void submit();}}>
   <div className="dialog-body">
    <Field label={t("资源链接")}><textarea aria-label={t("资源链接")} spellCheck={false} rows={3} placeholder={t("粘贴视频或文件链接，每行一个")} value={urls} disabled={busy} onChange={e=>{setUrls(e.target.value);setParsed(null);setError('');}}/>
     <div className="input-actions"><span>{links.length>1?t("{0} 条链接", [links.length]):parsed?t("{0} · 可访问", [parsed.kind.toUpperCase()]):''}</span>
      <button type="button" className="text-button" disabled={busy} onClick={async()=>{try{setUrls(await call('importText'));setParsed(null);}catch(e){setError((e as Error).message);}}}><Upload size={14}/>{t("导入 TXT")}</button>
      <button type="button" className="text-button" disabled={busy||links.length!==1} onClick={()=>void inspect()}><Search size={14}/>{t("解析信息")}</button>
     </div>
    </Field>
    <Field label={links.length>1?t("文件名前缀（可选）"):t("文件名（可选）")}><input aria-label={t("文件名")} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></Field>
    <Field label={t("保存位置")}><div className="path-input"><input aria-label={t("任务保存文件夹")} value={folder} disabled={busy} onChange={e=>setFolder(e.target.value)}/><IconFolder disabled={busy} onChoose={async()=>{try{const next=await call<string|null>('chooseDirectory',folder);if(next)setFolder(next);}catch(e){setError((e as Error).message);}}}/></div></Field>
    <button type="button" className="disclosure" disabled={busy} aria-expanded={advanced} aria-controls="new-download-advanced" onClick={()=>setAdvanced(!advanced)}><ChevronDown size={16} className={advanced?'expanded':''}/>{t("高级选项")}{saved&&!edited&&<span>{t("已应用来源页")}</span>}</button>
    {advanced&&<div id="new-download-advanced" className="advanced-fields">
     <Field label={t("视频所在网站")} hint={t("可填网站首页，无需输入 https://；仍无法下载时改填播放页。")}><input aria-label={t("视频所在网站")} value={sourcePage} placeholder="www.example.com" autoCapitalize="none" spellCheck={false} disabled={busy} onChange={e=>editWebsite(e.target.value)} onBlur={normalizeWebsite}/></Field>
     {savedSites.length>1&&<Field label={t("已保存的网站")}><select aria-label={t("已保存的网站")} value={savedSites.includes(sourcePage)?sourcePage:''} disabled={busy} onChange={e=>editWebsite(e.target.value)}><option value="">{t("选择已保存的网站")}</option>{savedSites.map(site=><option key={site} value={site}>{site}</option>)}</select></Field>}
     {saved&&<button type="button" className="text-button" disabled={busy} onClick={async()=>{try{await call('forgetSourcePage',saved);setForgotten([...forgotten,saved]);setParsed(null);}catch(e){setError((e as Error).message);}}}>{t("忘记来源页")}</button>}
     {edited&&referer.trim()&&<div className="source-memory">
      <label className="check-label"><input type="checkbox" aria-label={t("下载成功后记住此网站")} checked={remember} disabled={busy} onChange={e=>setRemember(e.target.checked)}/>{t("下载成功后记住此网站")}</label>
      {remember&&candidate&&<p className="source-scope-preview">{t("适用于 {0}",[candidate.origin+candidate.directory])}</p>}
      {remember&&conflict&&<p className="field-hint" role="status">{t("此范围已有其他来源页，已保留原规则。本次下载不受影响。")}</p>}
      {remember&&<><button type="button" className="text-button" disabled={busy} aria-expanded={sourceAdvanced} aria-controls="new-source-scope" onClick={()=>setSourceAdvanced(!sourceAdvanced)}>{t("调整生效范围")}</button>
       {sourceAdvanced&&<Field label={t("生效范围")}><select id="new-source-scope" aria-label={t("生效范围")} value={scopeMode} disabled={busy} onChange={e=>setScopeMode(e.target.value as SourceScopeMode)}><option value="auto">{t("自动识别")}</option><option value="host">{t("同一下载服务器")}</option><option value="directory">{t("同一下载目录")}</option></select></Field>}
      </>}
     </div>}
     <Field label="Cookie"><input aria-label="Cookie" type="password" autoComplete="off" value={cookie} disabled={busy} onChange={e=>setCookie(e.target.value)}/></Field>
    </div>}
    {error&&<ErrorMessage value={error}/>}
   </div>
   <footer className="dialog-footer"><Button onClick={onClose} disabled={busy}>{t("取消")}</Button><Button type="submit" kind="primary" disabled={busy}>{busy&&<LoaderCircle className="spin" size={16}/>} {settings.autoStart?t("开始下载"):t("添加任务")}</Button></footer>
  </form>
 </Dialog>;
}
function IconFolder({disabled,onChoose}:{disabled:boolean;onChoose:()=>void}){
 return <Button title={t("选择文件夹")} aria-label={t("选择文件夹")} disabled={disabled} onClick={onChoose}><Folder size={17}/></Button>;
}
