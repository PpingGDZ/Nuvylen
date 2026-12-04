import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {_electron} from 'playwright';
import {DatabaseSync} from 'node:sqlite';
import http from 'node:http';
import {execFileSync} from 'node:child_process';
const root=await fs.mkdtemp(path.resolve('.runtime/Nuvylen-onboarding-'));
const sourceExecutable=path.resolve(process.env.NUVYLEN_TEST_EXE||'release/Nuvylen-0.1.2/Nuvylen.exe');
// Exercise the optional lightweight edition's repair gate without stripping
// components from the actual complete distribution or changing real profiles.
const fixture=path.join(root,'lightweight-fixture');
await fs.cp(path.dirname(sourceExecutable),fixture,{recursive:true,filter:source=>source!==path.join(path.dirname(sourceExecutable),'resources','engines')});
const executable=path.join(fixture,path.basename(sourceExecutable));
const catalog=JSON.parse(await fs.readFile('electron/component-catalog.json','utf8'));
const releaseConfig=JSON.parse(await fs.readFile('electron/release-config.json','utf8'));
const componentsRepository=releaseConfig.componentsRepository??releaseConfig.githubRepository;
const pack=path.join(root,'extracted-component-pack');
await fs.mkdir(pack);
execFileSync('tar.exe',['-xf',path.resolve(`release/Nuvylen-components-${catalog.version.slice(0,12)}.zip`),'-C',pack],{windowsHide:true});
let app;
await fs.mkdir('test-results',{recursive:true});
const report={checks:[],status:'running',root,scope:'isolated lightweight repair fixture copied from the complete application; not default first-run UX'};
const server=http.createServer((req,res)=>{
 if(req.url.startsWith('/interrupted-component?')){
  const size=Number(new URL(req.url,'http://localhost').searchParams.get('size'));
  const cutoff=Math.min(3*1024*1024,Math.floor(size/2));
  res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':size});
  let sent=0;
  const timer=setInterval(()=>{
   const length=Math.min(128*1024,cutoff-sent);
   res.write(Buffer.alloc(length));sent+=length;
   if(sent>=cutoff){clearInterval(timer);setTimeout(()=>res.destroy(),20);}
  },40);
  res.on('close',()=>clearInterval(timer));return;
 }
 res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':4*1024*1024});
 const timer=setInterval(()=>res.write(Buffer.alloc(16384)),40);
 res.on('close',()=>clearInterval(timer));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
async function launch(){
 app=await _electron.launch({executablePath:executable,args:[],env:{...process.env,NUVYLEN_DATA_DIR:root,NUVYLEN_DEV_URL:''},timeout:45000});
 await app.evaluate(({session},{origin,componentsRepository,catalog})=>{
  const system=session.fromPartition('download-system-proxy'),original=system.fetch.bind(system);
  globalThis.__setupUpdateRequests=[];globalThis.__componentRequests=[];globalThis.__componentMode=404;
  globalThis.__holdComponentRequests=true;globalThis.__heldComponentRequests=[];
  system.fetch=async(url,options)=>{
   if(String(url).startsWith(`https://github.com/${componentsRepository}/releases/download/components-`)){
    globalThis.__componentRequests.push(String(url));
    if(globalThis.__holdComponentRequests)await new Promise((resolve,reject)=>{
     const signal=options?.signal;
     const abort=()=>reject(signal.reason);
     if(signal?.aborted)return abort();
     const release=()=>{signal?.removeEventListener('abort',abort);resolve();};
     globalThis.__heldComponentRequests.push(release);
     signal?.addEventListener('abort',abort,{once:true});
    });
    if(globalThis.__componentMode==='interrupted'){
     const item=catalog.files.find(item=>String(url).endsWith(`-${item.name}.gz`));
     const response=await original(origin+`/interrupted-component?size=${item.packedSize}`,options);
     return new Response(response.body,{status:response.status,headers:response.headers});
    }
    await new Promise(resolve=>setTimeout(resolve,500));
    return new Response('not available',{status:globalThis.__componentMode});
   }
   if(!String(url).startsWith('https://api.github.com/repos/PpingGDZ/Nuvylen/releases?'))return original(url,options);
   globalThis.__setupUpdateRequests.push(String(url));
   return new Response('{"message":"Not Found"}',{status:404});
  };
 },{origin:`http://127.0.0.1:${server.address().port}`,componentsRepository,catalog});
 const page=await app.firstWindow();
 await page.waitForLoadState('domcontentloaded');
 return page;
}
const localInstall=page=>page.getByRole('button',{name:/^(选择组件文件夹|从本地安装)$/,exact:true});
async function quit(page){
 const exited=new Promise(resolve=>app.process().once('exit',resolve));
 await page.evaluate(()=>window.desktop.quitApp());
 await exited;app=null;
}
try{
 let page=await launch();
 await page.getByRole('heading',{name:'开始之前，请阅读使用声明'}).waitFor();
 assert.equal((await page.evaluate(()=>window.desktop.importComponentPack())).ok,false);
 assert.equal((await page.evaluate(()=>window.desktop.addTasks({items:[{url:'https://example.invalid/file.zip'}]}))).ok,false);
 await page.getByRole('region',{name:'使用声明全文'}).evaluate(el=>el.scrollTop=el.scrollHeight);
 await page.getByRole('checkbox',{name:'我已阅读并同意使用声明'}).check();
 await page.getByRole('button',{name:'同意并开始使用',exact:true}).click();
 await page.getByRole('heading',{name:'完成首次运行准备'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'新建下载',exact:true}).count(),0);
 const blocked=await page.evaluate(()=>window.desktop.addTasks({items:[{url:'https://example.invalid/file.zip'}]}));
 assert.equal(blocked.ok,false);assert.match(blocked.error,/组件/);
 await page.keyboard.press('Control+n');
 assert.equal(await page.getByRole('dialog').count(),0);
 await page.screenshot({path:'test-results/component-setup-real.png'});
 report.checks.push('packaged first run enforces declaration before components, and components before downloads and hotkeys');
 const online=page.getByRole('button',{name:'下载并安装组件',exact:true});
 await online.click();
 await page.getByRole('status').filter({hasText:/正在连接下载服务|正在下载运行组件/}).waitFor();
 assert.equal(await online.count(),0,'busy action must change label immediately');
 await app.evaluate(()=>{globalThis.__holdComponentRequests=false;for(const release of globalThis.__heldComponentRequests)release();globalThis.__heldComponentRequests=[];});
 await page.getByRole('alert').filter({hasText:'尚未公开'}).waitFor();
 await online.waitFor({state:'visible'});
 assert.equal(await online.isEnabled(),true);
 const firstRequests=await app.evaluate(()=>globalThis.__componentRequests);
 assert.equal(firstRequests.length,3,'at most three workers can request unpublished components');
 assert.equal(new Set(firstRequests).size,3,'unpublished components must not be retried');
 await page.screenshot({path:'test-results/component-unpublished-fixed.png'});
 // Repeated clicks can retry but may not overlap or erase the actionable error.
 await app.evaluate(()=>{globalThis.__componentMode=403;});
 await online.dblclick();
 await page.getByRole('alert').filter({hasText:'HTTP 403'}).waitFor();
 const secondRequests=(await app.evaluate(()=>globalThis.__componentRequests)).slice(firstRequests.length);
 assert.equal(secondRequests.length,3,'double submission must not start a second worker pool');
 assert.equal(new Set(secondRequests).size,3,'denied components must not be retried');
 await page.getByRole('combobox',{name:'Language',exact:true}).selectOption('en');
 await page.getByRole('alert').filter({hasText:'component service denied access'}).waitFor();
 await page.getByRole('combobox',{name:'Language',exact:true}).selectOption('zh-Hans');
 report.checks.push('mocked unpublished/denied release: immediate connecting state, persistent actionable localized error, retry enabled and double submission blocked');
 await app.evaluate(()=>{globalThis.__componentMode='interrupted';});
 await online.click();
 await page.getByRole('status').filter({hasText:'正在下载运行组件'}).waitFor();
 await page.waitForFunction(()=>Number(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow'))>=1);
 await page.screenshot({path:'test-results/component-progress-fixed.png'});
 await page.getByRole('alert').filter({hasText:'已保留下载进度'}).waitFor({timeout:30000});
 await online.waitFor({state:'visible'});
 assert.ok(await page.getByRole('progressbar').count(),'last progress stays visible after failure');
 report.checks.push('mocked interrupted stream reports received bytes and progress, stops with network guidance and retains visible last progress');
 // Simulate cancel and a mismatched pack through the actual native-dialog IPC.
 await app.evaluate(({dialog})=>{dialog.showOpenDialog=async()=>({canceled:true,filePaths:[]});});
 await localInstall(page).click();
 await localInstall(page).waitFor({state:'visible'});
 const empty=path.join(root,'empty-pack');await fs.mkdir(empty);
 const requestsBefore=(await app.evaluate(()=>globalThis.__componentRequests)).length;
 await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});},empty);
 await localInstall(page).click();
 await page.getByRole('alert').filter({hasText:'完整解压'}).waitFor();
 assert.equal((await app.evaluate(()=>globalThis.__componentRequests)).length,requestsBefore);
 const broken=path.join(root,'wrong-pack');await fs.mkdir(broken);
 await fs.writeFile(path.join(broken,'ffmpeg.exe.gz'),'not a component');
 await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});},broken);
 await localInstall(page).click();
 await page.getByRole('alert').filter({hasText:'恢复数据损坏'}).waitFor();
 assert.equal((await page.evaluate(()=>window.desktop.snapshot())).value.components.complete,false);
 await fs.access(path.join(root,'components')).then(()=>assert.fail('partial components published'),error=>assert.equal(error.code,'ENOENT'));
 report.checks.push('native dialog cancellation and invalid pack preserve blocked state and offer retry');
 await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});},pack);
 await localInstall(page).click();
 await page.getByRole('heading',{name:'下载',exact:true}).waitFor({timeout:90000});
 let snapshot=(await page.evaluate(()=>window.desktop.snapshot())).value;
 assert.equal(snapshot.components.complete,true);
 assert.equal(snapshot.consent.required,false);
 const saved=await page.evaluate(async()=>{const s=(await window.desktop.snapshot()).value;return window.desktop.saveSettings({...s.settings,theme:'light',notifications:false,networkMode:'direct'});});
 assert.equal(saved.ok,true);
 const added=await page.evaluate(()=>window.desktop.addTasks({items:[{url:'https://example.invalid/paused.zip',title:'保留任务'}],startNow:false,headers:{Cookie:'private test credential'}}));
 assert.equal(added.ok,true);
 const taskId=added.value[0];
 const db=new DatabaseSync(path.join(root,'nuvylen.sqlite'),{readOnly:true});
 let cipher;try{cipher=JSON.parse(db.prepare('SELECT data FROM tasks').get().data).secret;}finally{db.close();}
 assert.ok(cipher&&!cipher.includes('private test credential'));
 const digest=await app.evaluate(({safeStorage},secret)=>safeStorage.decryptString(Buffer.from(secret,'base64')),cipher);
 assert.deepEqual(JSON.parse(digest),{Cookie:'private test credential'});
 for(const item of catalog.files){
  const data=await fs.readFile(path.join(root,'components',item.name));
  assert.equal(createHash('sha256').update(data).digest('hex'),item.sha256);
 }
 await page.screenshot({path:'test-results/component-ready-real.png'});
 report.checks.push('all ten components from the actual distributed recovery ZIP install offline, match reviewed SHA256 and unlock the packaged workspace');
 await quit(page);
 page=await launch();
 await page.getByRole('heading',{name:'下载',exact:true}).waitFor();
 snapshot=(await page.evaluate(()=>window.desktop.snapshot())).value;
 assert.equal(snapshot.components.complete,true);assert.equal(snapshot.consent.required,false);
 assert.equal(snapshot.settings.networkMode,'direct');assert.equal(snapshot.tasks[0].id,taskId);
 const decoded=await app.evaluate(({safeStorage},secret)=>safeStorage.decryptString(Buffer.from(secret,'base64')),cipher);
 assert.deepEqual(JSON.parse(decoded),{Cookie:'private test credential'});
 report.checks.push('restart retains installed components, consent, settings, paused task and encrypted credentials');
 await page.evaluate(async origin=>{
  const s=(await window.desktop.snapshot()).value;
  await window.desktop.saveSettings({...s.settings,allowLocalNetwork:true,saveDir:origin.folder,cacheDir:origin.folder});
  await window.desktop.addTasks({items:[{url:origin.url,title:'component-interruption.bin'}],startNow:true});
 },{folder:path.join(root,'downloads'),url:`http://127.0.0.1:${server.address().port}/file.bin`});
 const downloadDeadline=performance.now()+30000;
 let receiving=false;
 do{
  const state=(await page.evaluate(()=>window.desktop.snapshot())).value;
  receiving=state.tasks.some(t=>t.status==='downloading'&&t.downloaded>0);
  if(receiving)break;
  await new Promise(resolve=>setTimeout(resolve,100));
 }while(performance.now()<downloadDeadline);
 assert.equal(receiving,true,'component-loss test must interrupt an actual receiving transfer');
 await fs.rename(path.join(root,'components','ffprobe.exe'),path.join(root,'components','ffprobe.exe.missing'));
 const incomplete=await page.evaluate(()=>window.desktop.programStatus());
 assert.equal(incomplete.ok,true);assert.equal(incomplete.value.complete,false);
 await page.getByRole('heading',{name:'完成首次运行准备'}).waitFor();
 assert.ok((await page.evaluate(()=>window.desktop.snapshot())).value.tasks.every(t=>t.status==='paused'));
 await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});},pack);
 await localInstall(page).click();
 await page.getByRole('heading',{name:'下载',exact:true}).waitFor({timeout:90000});
 report.checks.push('runtime component loss pauses active transfers before opening the repair gate; repair remains usable and preserves paused work');
 await page.getByRole('complementary',{name:'应用侧栏'}).getByRole('button',{name:'设置',exact:true}).click();
 await page.getByRole('navigation',{name:'设置分组'}).getByRole('button',{name:'关于',exact:true}).click();
 await page.getByRole('button',{name:'检查更新',exact:true}).click();
 await page.getByRole('status').filter({hasText:'暂未找到公开发布版本'}).waitFor();
 assert.ok((await app.evaluate(()=>globalThis.__setupUpdateRequests)).length>0);
 await page.getByRole('heading',{name:'程序完整',exact:true}).waitFor();
 await page.screenshot({path:'test-results/release-about-real.png'});
 report.checks.push('configured repository: mocked HTTP 404 reports no public release, without claiming the installed app is current; live online acceptance is separate');
 await quit(page);
 report.status='passed';console.log(report.checks.join('\n'));
}catch(error){
 report.status='failed';report.error=error.stack;
 if(app){
  const page=await app.firstWindow().catch(()=>null);
  if(page){
   report.visibleState=await page.locator('body').innerText().catch(()=>null);
   await page.screenshot({path:'test-results/component-setup-failure.png'}).catch(()=>{});
  }
 }
 throw error;
}
finally{
 if(app)await app.close();
 server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
 await fs.writeFile('test-results/component-setup-real.json',JSON.stringify(report,null,2));
 const relative=path.relative(path.resolve('.runtime'),root);
 if(report.status==='passed'&&relative.startsWith('Nuvylen-onboarding-')&&!relative.includes(path.sep))
  await fs.rm(root,{recursive:true,force:true,maxRetries:5});
}
