import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {Store,defaults,validateSettings} from '../electron/core.mjs';
import {TERMS_VERSION,consentState,acceptTerms} from '../shared/usage-terms.mjs';
import {matchSourcePage} from '../electron/source-pages.mjs';
import {saveFeedback} from '../electron/feedback.mjs';
import {Components} from '../electron/components.mjs';
import {installTray} from '../electron/tray-lifecycle.mjs';

test('fresh install defaults and close behavior migration preserve existing user choices',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-preferences-'));
 try{
  let store=new Store(root,defaults(root));
  assert.equal(store.settings.concurrentTasks,10);assert.equal(store.settings.theme,'system');assert.equal(store.settings.networkMode,'system');assert.equal(store.settings.closeBehavior,'tray');
  assert.equal(store.settings.cleanup,true);assert.equal(store.settings.autoStart,true);
  const {closeBehavior,...legacy}={...store.settings,theme:'dark',networkMode:'direct',concurrentTasks:3,cleanup:false};
  store.db.prepare('INSERT OR REPLACE INTO settings (id,data) VALUES (1,?)').run(JSON.stringify(legacy));store.close();
  store=new Store(root,defaults(root));assert.equal(store.settings.closeBehavior,'tray');assert.equal(store.settings.concurrentTasks,3);assert.equal(store.settings.cleanup,false);assert.equal(store.settings.theme,'dark');assert.equal(store.settings.networkMode,'direct');
  assert.throws(()=>validateSettings({...store.settings,closeBehavior:'invalid'}),/关闭/);store.saveSettings({...store.settings,closeBehavior:'exit'});store.close();
  store=new Store(root,defaults(root));assert.equal(store.settings.closeBehavior,'exit');store.close();
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('usage confirmation is explicit, versioned, durable and independent of preferences',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-consent-'));
 try{
  let store=new Store(root,defaults(root));assert.equal(consentState(store).required,true);
  for(const input of [{version:TERMS_VERSION,accepted:false,readToEnd:true},{version:TERMS_VERSION,accepted:true,readToEnd:false},{version:'old',accepted:true,readToEnd:true}])assert.throws(()=>acceptTerms(store,input),/声明/);
  store.saveSettings({...store.settings,consent:{accepted:true}});assert.equal(consentState(store).required,true);
  acceptTerms(store,{version:TERMS_VERSION,accepted:true,readToEnd:true});const state=consentState(store);assert.equal(state.required,false);assert.ok(Date.parse(state.acceptedAt));store.close();
  store=new Store(root,defaults(root));assert.deepEqual(consentState(store),state);store.setState('usage-consent',{version:'old',acceptedAt:state.acceptedAt});assert.equal(consentState(store).required,true);store.close();
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('source management edits scopes, rejects conflicts atomically and supports batch/clear',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-rules-'));
 const first={origin:'https://cdn.example',directory:'/',referer:'https://site.example/watch?id=1#view'},nested={origin:'https://cdn.example',directory:'/library/',referer:'https://other.example/'};
 try{
  const store=new Store(root,defaults(root));const saved=store.saveSourceRule(first);assert.equal(saved.referer,'https://site.example/watch?id=1');store.saveSourceRule(nested);
  assert.equal(matchSourcePage(store.sourcePages,'https://cdn.example/library/file.m3u8').referer,nested.referer);
  assert.throws(()=>store.saveSourceRule({...nested,referer:'https://x.example/'},saved),/已存在/);assert.equal(store.sourcePages.length,2);
  assert.throws(()=>store.deleteSourceRules([saved,{...nested,directory:'/../'}]),/路径/);assert.equal(store.sourcePages.length,2);
  const updated=store.saveSourceRule({...saved,directory:'/new/',referer:'https://site.example/page?a=b'},saved);assert.equal(store.sourcePages.length,2);assert.equal(matchSourcePage(store.sourcePages,'https://cdn.example/unmatched/file'),undefined);
  store.deleteSourceRules([updated,nested]);assert.equal(store.sourcePages.length,0);store.saveSourceRule(first);store.clearSourceRules();store.close();
  const again=new Store(root,defaults(root));assert.equal(again.sourcePages.length,0);again.close();
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('feedback is local-only and includes only consented, whitelisted environment fields',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-feedback-'));
 try{
  const environment={version:'0.1.2',platform:'win32',arch:'x64',networkMode:'system',cookie:'secret',tasks:['private']};
  const input={category:'下载问题',description:'暂停之后继续下载时出现了网络错误',contact:'',includeEnvironment:false};
  let saved=saveFeedback(root,input,environment);let report=JSON.parse(await fs.readFile(saved.file,'utf8'));assert.equal(report.status,'local-only');assert.equal(report.environment,undefined);
  saved=saveFeedback(root,{...input,includeEnvironment:true},environment);report=JSON.parse(await fs.readFile(saved.file,'utf8'));assert.deepEqual(report.environment,{version:'0.1.2',platform:'win32',arch:'x64',networkMode:'system'});assert.throws(()=>saveFeedback(root,{...input,description:'短'},environment),/描述/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
function trayFixture(fail=false){
 const app=new EventEmitter(),window=new EventEmitter();let quits=0,shows=0,hidden=false,mode='tray',consent=true,quitting=false;
 app.quit=()=>{quits++;};Object.assign(window,{isDestroyed:()=>false,isMinimized:()=>false,show:()=>{hidden=false;shows++;},hide:()=>{hidden=true;},focus:()=>{}});
 class Tray extends EventEmitter{constructor(){super();if(fail)throw new Error('no tray');}setToolTip(){}setContextMenu(menu){this.menu=menu;}isDestroyed(){return !!this.dead;}destroy(){this.dead=true;}}
 let menu;const control=installTray({app,window,Tray,Menu:{buildFromTemplate:value=>(menu=value)},icon:'test',getCloseBehavior:()=>mode,hasConsent:()=>consent,isQuitting:()=>quitting});
 const close=()=>{let prevented=false;window.emit('close',{preventDefault:()=>{prevented=true;}});return prevented;};
 return {control,app,window,close,get hidden(){return hidden;},get quits(){return quits;},get shows(){return shows;},get menu(){return menu;},set mode(v){mode=v;},set consent(v){consent=v;},set quitting(v){quitting=v;}};
}
test('tray X hides, restore works and explicit exit is distinct from close',()=>{
 const f=trayFixture();assert.equal(f.close(),true);assert.equal(f.hidden,true);assert.equal(f.quits,0);f.menu[0].click();assert.equal(f.hidden,false);assert.equal(f.shows,1);f.menu[2].click();assert.equal(f.quits,1);
 f.mode='exit';f.close();assert.equal(f.quits,2);f.mode='tray';f.consent=false;f.close();assert.equal(f.quits,3);f.quitting=true;assert.equal(f.close(),false);f.control.destroy();assert.equal(f.control.available(),false);
});
test('an unavailable tray never strands an invisible application',()=>{const f=trayFixture(true);assert.equal(f.control.available(),false);f.close();assert.equal(f.hidden,false);assert.equal(f.quits,1);});
const hash=data=>createHash('sha256').update(data).digest('hex');
async function componentFixture(){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-components-')),base=path.join(root,'base'),recovery=path.join(root,'recovery'),installed=path.join(root,'user/components');await fs.mkdir(base);await fs.mkdir(recovery);
 const files=[];for(const name of ['download.exe','codec.dll']){const data=Buffer.from('trusted exact component '+name),packed=gzipSync(data);await fs.writeFile(path.join(base,name),data);await fs.writeFile(path.join(recovery,name+'.gz'),packed);files.push({name,size:data.length,sha256:hash(data),packedSize:packed.length,packedSha256:hash(packed)});}
 const catalog={version:'test-v1',files};return {root,base,recovery,installed,catalog,manager:new Components(base,recovery,installed,catalog)};
}
test('repair restores missing DLL and same-size corruption, preserving the exact build',async()=>{
 const f=await componentFixture();try{
  assert.equal((await f.manager.status()).complete,true);await fs.unlink(path.join(f.base,'codec.dll'));await fs.writeFile(path.join(f.base,'download.exe'),Buffer.alloc(f.catalog.files[0].size));assert.equal((await f.manager.status()).missing,2);
  const one=f.manager.repair(),two=f.manager.repair();assert.equal(one,two);assert.equal((await one).repaired,2);assert.equal((await f.manager.status()).complete,true);assert.equal(new Components(f.base,f.recovery,f.installed,f.catalog).directory,f.installed);
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});
test('corrupt recovery data cannot replace a working component set or publish a partial repair',async()=>{
 const f=await componentFixture();try{
  await fs.unlink(path.join(f.base,'codec.dll'));await f.manager.repair();await fs.unlink(path.join(f.installed,'codec.dll'));await fs.writeFile(path.join(f.recovery,'codec.dll.gz'),'corrupt');
  await assert.rejects(f.manager.repair(),/恢复数据损坏/);assert.equal(f.manager.directory,f.installed);assert.equal(await fs.readFile(path.join(f.installed,'download.exe'),'utf8'),'trusted exact component download.exe');assert.equal(f.manager.repairing,null);assert.equal((await fs.readdir(path.dirname(f.installed))).filter(name=>name.startsWith('components-stage-')).length,0);
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});

test('missing components download from the verified release and install only after every hash passes',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-component-download-'));
 try{
  const base=path.join(root,'base'),recovery=path.join(root,'recovery'),installed=path.join(root,'user/components');
  await fs.mkdir(base);await fs.mkdir(recovery);
  const files=[],payloads=new Map();
  for(const name of ['download.exe','codec.dll']){
   const data=Buffer.from(`verified ${name}`),packed=gzipSync(data),sha256=hash(data),packedSha256=hash(packed);
   files.push({name,size:data.length,sha256,packedSize:packed.length,packedSha256});payloads.set(name,packed);
  }
  const catalog={version:'123456789abc-build',files},prefix=`Nuvylen-components-${catalog.version.slice(0,12)}-`;
  const assets=[...payloads].map(([name,data])=>({name:`${prefix}${name}.gz`,browser_download_url:`https://github.com/example/nuvylen/releases/download/v1/${name}.gz`}));
  const systemSession={async fetch(url){
   if(url==='https://api.github.com/repos/example/nuvylen/releases/tags/components-123456789abc')return new Response(JSON.stringify({assets}),{status:200,headers:{'content-type':'application/json'}});
   const name=decodeURIComponent(new URL(url).pathname.split('/').at(-1)).replace(/\.gz$/,'');
   return new Response(payloads.get(name),{status:200,headers:{'content-length':String(payloads.get(name).length)}});
  }};
  const manager=new Components(base,recovery,installed,catalog,{githubRepository:'example/nuvylen',releaseTag:'components-123456789abc'}),progress=[];
  const result=await manager.repair(systemSession,value=>progress.push(value));
  assert.equal(result.complete,true);assert.equal(result.repaired,2);assert.equal((await manager.status()).complete,true);
  for(const file of files)assert.equal(await fs.readFile(path.join(installed,file.name),'utf8'),`verified ${file.name}`);
  assert.ok(progress.some(value=>value.percent===100));
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test('component setup refuses unconfigured download sources without changing the install',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-component-source-'));
 try{
  const base=path.join(root,'base'),recovery=path.join(root,'recovery'),installed=path.join(root,'user/components');
  await fs.mkdir(base);await fs.mkdir(recovery);
  const data=Buffer.from('expected binary'),packed=gzipSync(data),catalog={version:'build',files:[{name:'app.exe',size:data.length,sha256:hash(data),packedSize:packed.length,packedSha256:hash(packed)}]};
  const manager=new Components(base,recovery,installed,catalog);
  await assert.rejects(manager.repair({fetch:async()=>{throw new Error('should not fetch');}}),/尚未配置在线发布地址/);
  await assert.rejects(fs.access(installed),{code:'ENOENT'});
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
