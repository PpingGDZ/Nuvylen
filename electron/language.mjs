import {isLanguage,resolveLanguage,setLocale} from '../shared/i18n.mjs';
export function languageState(store,preferredLanguages){
 const preference=store.getState('interface-language');
 const valid=isLanguage(preference)?preference:'system';
 return {preference:valid,resolved:resolveLanguage(valid,preferredLanguages),preferredLanguages:[...preferredLanguages]};
}
export function saveLanguage(store,input,preferredLanguages){
 if(!isLanguage(input))throw new Error('界面语言无效');
 store.setState('interface-language',input);
 const state=languageState(store,preferredLanguages);setLocale(state.resolved);return state;
}
