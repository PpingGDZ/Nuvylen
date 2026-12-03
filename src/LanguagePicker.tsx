import {useState} from 'react';
import {Languages,LoaderCircle} from 'lucide-react';
import {call} from './api';
import {resolveLanguage} from '../shared/i18n.mjs';
import {applyLanguage,languages,t,useLanguage} from './i18n';
import type {LanguageState} from './i18n';

export default function LanguagePicker({compact=false}:{compact?:boolean}){
 const state=useLanguage(),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
 const system=languages.find(item=>item.id===resolveLanguage('system',state.preferredLanguages))?.name||'English';
 return <div className={`language-picker ${compact?'compact':''}`}>
  <label><Languages size={16} aria-hidden="true"/><span>{compact?'Language':t('语言 / Language')}</span>
   <select aria-label="Language" value={state.preference} disabled={busy} onChange={async event=>{
    const preference=event.target.value;setBusy(true);setFailed(false);
    try{applyLanguage(await call<LanguageState>('saveLanguage',preference));}catch{setFailed(true);}finally{setBusy(false);}
   }}>
    <option value="system">{t('跟随系统（当前：{0}）',[system])}</option>
    {languages.map(item=><option key={item.id} value={item.id} lang={item.id}>{item.name}</option>)}
   </select>{busy&&<LoaderCircle size={14} className="spin" aria-hidden="true"/>}
  </label>
  {failed&&<p className="inline-error" role="alert">{t('语言切换失败，原设置已保留。')}</p>}
 </div>;
}
