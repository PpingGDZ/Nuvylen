import {t} from './i18n';
import {useEffect,useState} from 'react';
import {Check,ChevronDown,Link2,Pencil,Plus,Search,Trash2} from 'lucide-react';
import type {SourcePageRule,SourceScopeMode} from '../electron/source-pages.mjs';
import {normalizeSourceUrl,sourceRuleFromInput,sourceRuleKey} from '../electron/source-pages.mjs';
import {Button,Dialog,Field,IconButton,ErrorMessage} from './ui';
import {call} from './api';

type Editor={previous?:SourcePageRule;downloadUrl:string;referer:string;mode:SourceScopeMode;directory:string};
const empty:Editor={downloadUrl:'',referer:'',mode:'auto',directory:'/'};
export default function SourceManager({rules,onChanged}:{rules:SourcePageRule[];onChanged:()=>void}){
 const [query,setQuery]=useState(''),[selected,setSelected]=useState(new Set<string>()),[editor,setEditor]=useState<Editor|null>(null),[advanced,setAdvanced]=useState(false),[remove,setRemove]=useState<SourcePageRule[]|null>(null),[clear,setClear]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{const keys=new Set(rules.map(sourceRuleKey));setSelected(old=>[...old].every(key=>keys.has(key))?old:new Set([...old].filter(key=>keys.has(key))));},[rules]);
 const visible=rules.filter(rule=>`${rule.origin}${rule.directory} ${rule.referer}`.toLowerCase().includes(query.toLowerCase()));
 const all=visible.length>0&&visible.every(rule=>selected.has(sourceRuleKey(rule))),some=!all&&visible.some(rule=>selected.has(sourceRuleKey(rule)));
 function toggle(rule:SourcePageRule){setSelected(current=>{const next=new Set(current),key=sourceRuleKey(rule);next.has(key)?next.delete(key):next.add(key);return next;});}
 async function save(){if(!editor)return;setBusy(true);setError('');try{const rule=sourceRuleFromInput({...editor,directory:editor.directory.trim()});await call('saveSourceRule',{rule,previous:editor.previous});setEditor(null);onChanged();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 async function deleteRules(){setBusy(true);setError('');try{if(clear)await call('clearSourceRules');else await call('deleteSourceRules',remove);setClear(false);setRemove(null);setSelected(new Set());onChanged();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 let preview:SourcePageRule|undefined;
 if(editor?.downloadUrl.trim()&&editor.referer.trim()){try{preview=sourceRuleFromInput(editor);}catch{}}
 function updateEditor(patch:Partial<Editor>){setEditor(current=>current?{...current,...patch}:null);setError('');}
 function normalizeWebsite(){if(!editor?.referer.trim())return;try{updateEditor({referer:normalizeSourceUrl(editor.referer)});}catch{}}
 return <div className="source-manager">
  <p className="settings-intro">{t("保存一次网站网址，匹配的下载链接会自动沿用。")}</p>
  <div className="source-toolbar"><label className="source-search"><Search size={15}/><input aria-label={t("搜索来源页")} placeholder={t("搜索网址或域名")} value={query} onChange={e=>setQuery(e.target.value)}/></label><Button kind="primary" onClick={()=>{setError('');setAdvanced(false);setEditor({...empty});}}><Plus size={15}/>{t("添加来源页")}</Button></div>
  <section className="settings-section source-rules"><div className="source-selection"><label className="check-label"><input type="checkbox" aria-label={t("全选来源页")} checked={all} ref={node=>{if(node)node.indeterminate=some;}} disabled={!visible.length} onChange={()=>setSelected(current=>{const next=new Set(current);for(const rule of visible)all?next.delete(sourceRuleKey(rule)):next.add(sourceRuleKey(rule));return next;})}/>{t("全选")}</label><span>{selected.size?t("已选 {0} 条", [selected.size]):t("{0} 条规则", [rules.length])}</span>{selected.size>0&&<Button kind="danger" onClick={()=>{setError('');setRemove(rules.filter(rule=>selected.has(sourceRuleKey(rule))));}}><Trash2 size={14}/>{t("删除所选")}</Button>}<Button className="source-clear" disabled={!rules.length} onClick={()=>{setError('');setClear(true);}}>{t("清空全部")}</Button></div>
  {!visible.length?<div className="settings-empty"><Link2 size={23}/><span>{query?t("没有匹配的来源页"):t("还没有保存来源页")}</span></div>:visible.map(rule=><div className={`managed-rule ${selected.has(sourceRuleKey(rule))?'selected':''}`} key={sourceRuleKey(rule)}><input type="checkbox" aria-label={t('选择来源页 {0}',[rule.referer])} checked={selected.has(sourceRuleKey(rule))} onChange={()=>toggle(rule)}/><div className="rule-address"><strong title={rule.referer}>{rule.referer}</strong><span title={rule.origin+rule.directory}>{t('适用于 {0}',[rule.origin+rule.directory])}</span></div><IconButton label={t('编辑来源页 {0}',[rule.referer])} onClick={()=>{setError('');setAdvanced(false);setEditor({previous:rule,downloadUrl:rule.origin+rule.directory,referer:rule.referer,mode:'custom',directory:rule.directory});}}><Pencil size={15}/></IconButton><IconButton label={t('删除来源页 {0}',[rule.referer])} onClick={()=>{setError('');setRemove([rule]);}}><Trash2 size={15}/></IconButton></div>)}
  </section>
  {editor&&<Dialog title={editor.previous?t("编辑来源页"):t("添加来源页")} busy={busy} onClose={()=>setEditor(null)}>
   <form onSubmit={e=>{e.preventDefault();void save();}}>
    <div className="dialog-body source-form">
     <Field label={t("视频所在网站")} hint={t("可填网站首页，无需输入 https://；仍无法下载时改填播放页。")}>
      <input aria-label={t("视频所在网站")} value={editor.referer} placeholder="www.example.com" autoCapitalize="none" spellCheck={false} disabled={busy} onChange={e=>updateEditor({referer:e.target.value})} onBlur={normalizeWebsite}/>
     </Field>
     <Field label={t("下载链接")} hint={t("粘贴嗅探到的完整链接，程序会自动提取适用范围。")}>
      <input aria-label={t("下载链接")} value={editor.downloadUrl} placeholder="https://cdn.example.com/video/index.m3u8?…" autoCapitalize="none" spellCheck={false} disabled={busy} onChange={e=>updateEditor({downloadUrl:e.target.value,mode:'auto'})}/>
     </Field>
     {preview&&<p className="source-scope-preview" role="status">{t("适用于 {0}",[preview.origin+preview.directory])}</p>}
     <button type="button" className="disclosure" aria-expanded={advanced} aria-controls="source-rule-advanced" disabled={busy} onClick={()=>setAdvanced(!advanced)}><ChevronDown size={16} className={advanced?'expanded':''}/>{t("高级选项")}</button>
     {advanced&&<div id="source-rule-advanced" className="advanced-fields">
      <Field label={t("生效范围")}><select aria-label={t("生效范围")} value={editor.mode} disabled={busy} onChange={e=>updateEditor({mode:e.target.value as SourceScopeMode})}>
       <option value="auto">{t("自动识别")}</option><option value="host">{t("同一下载服务器")}</option><option value="directory">{t("同一下载目录")}</option><option value="custom">{t("自定义目录")}</option>
      </select></Field>
      {editor.mode==='custom'&&<Field label={t("匹配路径")} hint={t("路径 / 表示整个服务器，/videos/ 表示该目录。")}><input aria-label={t("匹配路径")} value={editor.directory} disabled={busy} onChange={e=>updateEditor({directory:e.target.value})}/></Field>}
     </div>}
     {error&&<ErrorMessage value={error}/>}
    </div>
    <footer className="dialog-footer"><Button disabled={busy} onClick={()=>setEditor(null)}>{t("取消")}</Button><Button kind="primary" type="submit" disabled={busy||!editor.downloadUrl.trim()||!editor.referer.trim()}><Check size={15}/>{busy?t("保存中…"):t("保存规则")}</Button></footer>
   </form>
  </Dialog>}
  {(remove||clear)&&<Dialog title={clear?t("清空全部来源页？"):t("删除来源页规则？")} busy={busy} onClose={()=>{setRemove(null);setClear(false);}}><div className="dialog-body"><p>{t('将删除 {0} 条规则。后续新任务不再使用这些来源页，已有任务不受影响。',[clear?rules.length:remove?.length])}</p>{error&&<ErrorMessage value={error}/>}</div><footer className="dialog-footer"><Button disabled={busy} onClick={()=>{setRemove(null);setClear(false);}}>{t("取消")}</Button><Button kind="danger-solid" disabled={busy} onClick={()=>void deleteRules()}>{busy?t("删除中…"):clear?t("清空来源页"):t("删除规则")}</Button></footer></Dialog>}
 </div>;
}
