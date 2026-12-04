import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {_electron} from 'playwright';

const workspace=path.resolve(import.meta.dirname,'..');
const root=await fs.mkdtemp(path.join(workspace,'.runtime/bundled-first-run-'));
const profile=path.join(root,'profile');
const executable=path.resolve(process.env.NUVYLEN_TEST_EXE||'release/Nuvylen-0.1.2/Nuvylen.exe');
const catalog=JSON.parse(await fs.readFile(path.join(workspace,'electron/component-catalog.json'),'utf8'));
const report={passed:false,scope:'actual complete packaged application, isolated user profile, unavailable network',checks:[]};
const errors=[];
let app;
async function launch(){
 app=await _electron.launch({executablePath:executable,args:[],
  env:{...process.env,NUVYLEN_DATA_DIR:profile,NUVYLEN_DEV_URL:''},timeout:45000});
 await app.evaluate(async({session,dialog})=>{
  const system=session.fromPartition('download-system-proxy'),original=system.fetch.bind(system);
  globalThis.__bundledComponentRequests=0;globalThis.__bundledFolderDialogs=0;
  system.fetch=async(url,options)=>{
   if(String(url).includes('/releases/download/components-'))globalThis.__bundledComponentRequests++;
   return original(url,options);
  };
  // An unreachable proxy affects this test session only.
  await system.setProxy({mode:'fixed_servers',proxyRules:'http=127.0.0.1:9;https=127.0.0.1:9',proxyBypassRules:'<-loopback>'});
  dialog.showOpenDialog=async()=>{globalThis.__bundledFolderDialogs++;return {canceled:true,filePaths:[]};};
 });
 const page=await app.firstWindow();
 page.on('pageerror',error=>errors.push(error.message));
 await page.waitForLoadState('networkidle');
 return page;
}
async function call(page,name,input){
 const result=await page.evaluate(({name,input})=>window.desktop[name](input),{name,input});
 assert.equal(result.ok,true,`${name}: ${result.error}`);return result.value;
}
async function quit(page){
 const exited=new Promise(resolve=>app.process().once('exit',resolve));
 await call(page,'quitApp');await exited;app=null;
}
async function assertNoSetup(page){
 await page.getByRole('heading',{name:'下载',exact:true}).waitFor({timeout:30000});
 assert.equal(await page.getByRole('heading',{name:'完成首次运行准备',exact:true}).count(),0);
 assert.equal((await call(page,'programStatus')).complete,true);
 assert.deepEqual(await app.evaluate(()=>({
  componentRequests:globalThis.__bundledComponentRequests,folderDialogs:globalThis.__bundledFolderDialogs,
 })),{componentRequests:0,folderDialogs:0});
}
try{
 let page=await launch();
 await call(page,'saveLanguage','zh-Hans');
 await page.getByRole('heading',{name:'开始之前，请阅读使用声明',exact:true}).waitFor();
 const initial=await call(page,'snapshot');
 assert.equal(initial.components.complete,true);
 assert.equal(initial.consent.required,true);
 assert.equal((await page.evaluate(()=>window.desktop.addTasks({items:[{url:'https://example.invalid/test.zip'}]}))).ok,false);
 await page.getByRole('region',{name:'使用声明全文'}).evaluate(element=>{element.scrollTop=element.scrollHeight;});
 await page.getByRole('checkbox',{name:'我已阅读并同意使用声明',exact:true}).check();
 const started=performance.now();
 await page.getByRole('button',{name:'同意并开始使用',exact:true}).click();
 await assertNoSetup(page);
 report.consentToWorkspaceMs=Math.round(performance.now()-started);
 const snapshot=await call(page,'snapshot');
 await call(page,'saveSettings',{...snapshot.settings,autoCheckUpdates:false,notifications:false});
 const added=await call(page,'addTasks',{items:[{url:'https://example.invalid/paused.zip',title:'离线首次使用记录'}],startNow:false});
 await fs.access(path.join(profile,'components')).then(()=>assert.fail('complete edition must not copy/download a second component set'),error=>assert.equal(error.code,'ENOENT'));
 await fs.access(path.join(profile,'component-downloads')).then(()=>assert.fail('complete edition must not create a component download cache'),error=>assert.equal(error.code,'ENOENT'));
 await page.screenshot({path:path.join(workspace,'test-results/bundled-first-run-offline.png')});
 report.checks.push('fresh profile with unavailable network: terms stay mandatory; accepting them enters the workspace without component downloads, folder selection or a duplicate component copy');
 await quit(page);

 // Simulate a previous lightweight edition leaving an incomplete installation.
 const installed=path.join(profile,'components'),cache=path.join(profile,'component-downloads',catalog.version);
 await fs.mkdir(installed,{recursive:true});await fs.mkdir(cache,{recursive:true});
 await fs.writeFile(path.join(installed,'.nuvylen-components.json'),JSON.stringify({version:catalog.version}));
 const broken=path.join(installed,catalog.files[0].name),partial=path.join(cache,catalog.files[0].name+'.gz.partial');
 await fs.writeFile(broken,'incomplete old component');await fs.writeFile(partial,'saved old download prefix');
 page=await launch();await assertNoSetup(page);
 const retained=await call(page,'snapshot');
 assert.equal(retained.consent.required,false);assert.equal(retained.settings.autoCheckUpdates,false);
 assert.equal(retained.tasks[0].id,added[0]);
 assert.equal(await fs.readFile(broken,'utf8'),'incomplete old component');
 assert.equal(await fs.readFile(partial,'utf8'),'saved old download prefix');
 report.checks.push('restart with an interrupted older component installation automatically uses healthy bundled files and preserves settings, consent, tasks and the old partial cache without accessing the network');
 assert.deepEqual(errors,[]);
 await quit(page);
 report.applicationAsarSha256=createHash('sha256').update(await fs.readFile(path.join(path.dirname(executable),'resources/app.asar'))).digest('hex');
 report.bundledComponentVersion=catalog.version;report.passed=true;
}catch(error){report.error=error.stack;throw error;}
finally{
 if(app)await app.close();
 await fs.writeFile(path.join(workspace,'test-results/bundled-first-run.json'),JSON.stringify(report,null,2)+'\n');
 if(report.passed&&path.dirname(root)===path.join(workspace,'.runtime')&&path.basename(root).startsWith('bundled-first-run-'))
  await fs.rm(root,{recursive:true,force:true,maxRetries:5});
}
console.log(JSON.stringify(report,null,2));
