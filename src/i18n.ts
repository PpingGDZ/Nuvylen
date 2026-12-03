import {useSyncExternalStore} from 'react';
import {setLocale,resolveLanguage} from '../shared/i18n.mjs';
import type {LanguagePreference,Language} from '../shared/i18n.mjs';
export {t,message,localizeError,dateTime,formatNumber,languages} from '../shared/i18n.mjs';
export type LanguageState={preference:LanguagePreference;resolved:Language;preferredLanguages:string[]};
let language:LanguageState={preference:'system',resolved:resolveLanguage('system',navigator.languages),preferredLanguages:[...navigator.languages]};
setLocale(language.resolved);
document.documentElement.lang=language.resolved;
const listeners=new Set<()=>void>();
export function applyLanguage(state:LanguageState){
 if(!state)return;
 const resolved=resolveLanguage(state.preference,state.preferredLanguages);
 const changed=language.preference!==state.preference||language.resolved!==resolved||language.preferredLanguages.join()!==state.preferredLanguages.join();
 if(!changed)return;
 language={...state,resolved};setLocale(resolved);
 document.documentElement.lang=resolved;
 if(changed)listeners.forEach(fn=>fn());
}
export function useLanguage(){return useSyncExternalStore(fn=>{listeners.add(fn);return()=>{listeners.delete(fn);};},()=>language);}
export const currentLanguage=()=>language;
