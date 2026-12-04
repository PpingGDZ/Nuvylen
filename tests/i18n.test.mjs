import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import {catalogs,languages,resolveLanguage,setLocale,t,message,localizeError,dateTime} from '../shared/i18n.mjs';
import {languageState,saveLanguage} from '../electron/language.mjs';
import {editMenuEntries} from '../electron/edit-menu.mjs';
import {taskMenuEntries} from '../electron/task-menu.mjs';
import {Store,defaults} from '../electron/core.mjs';
import {acceptTerms,consentState,TERMS_VERSION,usageTerms} from '../shared/usage-terms.mjs';

const slots=value=>[...value.matchAll(/\{(\d+)\}/g)].map(m=>m[1]).sort();
test('all nine catalogs contain complete matching keys and placeholders, including full terms',()=>{
 const base=Object.keys(catalogs['zh-Hans']).sort();
 assert.equal(languages.length,9);
 for(const {id}of languages){
  assert.deepEqual(Object.keys(catalogs[id]).sort(),base,id);
  for(const key of base){assert.ok(catalogs[id][key].trim(),`${id}: ${key}`);assert.deepEqual(slots(catalogs[id][key]),slots(key),`${id}: ${key}`);}
  for(const item of usageTerms){assert.ok(catalogs[id][item.title]);assert.ok(catalogs[id][item.body]);}
 }
});
test('OS language preferences honor scripts, priority and explicit overrides without geolocation',()=>{
 for(const [preferred,expected]of [
  [['zh-Hant-HK'],'zh-Hant'],[['zh-Hans-HK'],'zh-Hans'],[['zh-TW'],'zh-Hant'],[['zh-SG'],'zh-Hans'],
  [['ru-RU','ja-JP','en-US'],'ja'],[['ko-KR'],'ko'],[['es-MX'],'es'],[['pt-PT'],'pt-BR'],
  [['ar','ru'],'en'],[['fr-CA'],'fr'],[['de-AT'],'de'],[['en-GB'],'en'],
 ])assert.equal(resolveLanguage('system',preferred),expected);
 assert.equal(resolveLanguage('ja',['zh-CN']),'ja');
 assert.equal(resolveLanguage('__proto__',['ko-KR']),'ko');
});
test('language preference is durable, works before consent and never rewrites tasks/settings/consent',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-language-'));
 try{
  let store=new Store(dir,defaults(dir));const before=structuredClone(store.settings);
  assert.equal(consentState(store).required,true);
  assert.equal(saveLanguage(store,'ja',['zh-CN']).resolved,'ja');
  assert.equal(consentState(store).required,true);
  const task=store.add({url:'https://example.com/a.m3u8',title:'我的文件 {1}',saveDir:dir});
  const original=structuredClone(task);
  acceptTerms(store,{version:TERMS_VERSION,accepted:true,readToEnd:true});const receipt=consentState(store);
  for(const {id}of languages)saveLanguage(store,id,['zh-CN']);
  assert.deepEqual(store.tasks[0],original);assert.deepEqual(store.settings,before);assert.deepEqual(consentState(store),receipt);
  assert.throws(()=>saveLanguage(store,'invalid',['en']),/语言/);
  store.close();store=new Store(dir,defaults(dir));
  assert.equal(languageState(store,['en']).resolved,'de');
  assert.deepEqual(consentState(store),receipt);store.close();
 }finally{setLocale('en');await fs.rm(dir,{recursive:true,force:true});}
});
test('native edit menus use translated labels while retaining Electron editing roles',()=>{
 for(const {id}of languages){setLocale(id);const entries=editMenuEntries().filter(e=>e.role);
  assert.deepEqual(entries.map(e=>e.role),['undo','redo','cut','copy','paste','selectAll']);
  assert.equal(entries.find(e=>e.role==='paste').label,t('粘贴'));
  assert.ok(entries.every(e=>e.label));
 }
 setLocale('en');assert.equal(editMenuEntries()[0].label,'Undo');
 const entries=taskMenuEntries([{id:'1',status:'paused'}],()=>false,t);
 assert.equal(entries.find(e=>e.action==='resume').label,'Start');
 setLocale('zh-Hans');
});
test('language formatting preserves untrusted values and original diagnostics',()=>{
 assert.equal(t('查看 {0} 详情',['file {1}.mp4'],'en'),'View details for file {1}.mp4');
 assert.equal(message('发现新版本 v1.2.3，可到 GitHub 下载覆盖安装。','ja'),t('发现新版本 {0}，可到 GitHub 下载覆盖安装。',['v1.2.3'],'ja'));
 assert.equal(localizeError('EACCES: custom detail','en'),t('无法访问本地文件，请检查权限和保存位置。',[],'en'));
 const setupError='组件下载未完成。已保留下载进度，请检查网络或系统代理后重试，也可以使用“从本地安装”。';
 assert.equal(localizeError(setupError+'\nnet::ERR_CONNECTION_RESET','en'),t(setupError,[],'en'));
 for(const {id}of languages){
  assert.equal(localizeError('组件下载服务拒绝访问（HTTP 403）。请稍后重试，或使用“从本地安装”。',id),t('组件下载服务拒绝访问（HTTP {0}）。请稍后重试，或使用“从本地安装”。',['403'],id));
 }
 assert.ok(dateTime(1700000000000,'de'));
 assert.equal(t('{0} 项',[1],'en'),'1 item');
 assert.equal(t('{0} 项',[2],'en'),'2 items');
 assert.equal(t('复制 {0} 个链接',[1],'en'),'Copy 1 link');
 assert.equal(t('{0} 项',[1000],'de'),'1.000 Einträge');
});
test('renderer static text is translated; every explicit translation key exists',async()=>{
 const failures=[];
 for(const file of (await fs.readdir('src')).filter(f=>/\.tsx?$/.test(f))){
  const source=await fs.readFile('src/'+file,'utf8'),ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,file.endsWith('.tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  function visit(node){
   if(ts.isJsxText(node)&&/\p{Script=Han}/u.test(node.text))failures.push(`${file}: unlocalized text ${node.text}`);
   if(ts.isCallExpression(node)&&node.expression.getText(ast)==='t'&&ts.isStringLiteral(node.arguments[0])&&!Object.hasOwn(catalogs.en,node.arguments[0].text))failures.push(`${file}: missing key ${node.arguments[0].text}`);
   if(ts.isJsxAttribute(node)&&node.initializer&&ts.isStringLiteral(node.initializer)&&/\p{Script=Han}/u.test(node.initializer.text))failures.push(`${file}: unlocalized attribute ${node.initializer.text}`);
   ts.forEachChild(node,visit);
  }visit(ast);
 }
 assert.deepEqual(failures,[]);
});
