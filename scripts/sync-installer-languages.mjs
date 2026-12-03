import fs from 'node:fs/promises';
import {catalogs} from '../shared/i18n.mjs';

const ids={'zh-Hans':2052,'zh-Hant':1028,en:1033,ja:1041,ko:1042,es:3082,'pt-BR':1046,fr:1036,de:1031};
const keys=['快捷方式','选择如何从桌面和开始菜单打开 Nuvylen。','创建桌面快捷方式','创建开始菜单快捷方式'];
const escape=value=>value.replaceAll('$','$$').replaceAll('"','$\\"').replaceAll('\n','$\\r$\\n');
// NSIS also runs on Windows with non-UTF-8 active code pages.
let output='\ufeff; Generated from shared/locales. Keep installer labels aligned with the app.\n';
keys.forEach((key,index)=>{
 for(const [locale,id]of Object.entries(ids)){
  const text=catalogs[locale][key];
  if(!text)throw new Error(`Missing installer translation: ${locale}: ${key}`);
  output+=`LangString NuvylenShortcut${index} ${id} "${escape(text)}"\n`;
 }
});
await fs.writeFile(new URL('./installer-languages.nsh',import.meta.url),output);
console.log('Installer shortcut labels synchronized for nine languages.');
