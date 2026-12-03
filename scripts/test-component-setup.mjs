import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {_electron} from 'playwright';
import {DatabaseSync} from 'node:sqlite';
import http from 'node:http';
const root=await fs.mkdtemp(path.resolve('.runtime/Nuvylen-onboarding-'));
const executable=path.resolve(process.env.NUVYLEN_TEST_EXE||'release/Nuvylen-0.1.2/Nuvylen.exe');
const pack=path.resolve('.runtime/release-components');
let app;
await fs.mkdir('test-results',{recursive:true});
const report={checks:[],status:'running',root};
const server=http.createServer((_req,res)=>{
 res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':4*1024*1024});
 const timer=setInterval(()=>res.write(Buffer.alloc(16384)),40);
 res.on('close',()=>clearInterval(timer));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
async function launch(){
 app=await _electron.launch({executablePath:executable,args:[],env:{...process.env,NUVYLEN_DATA_DIR:root,NUVYLEN_DEV_URL:''},timeout:45000});
 return app.firstWindow();
}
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
 // Simulate cancel and a mismatched pack through the actual native-dialog IPC.
 await app.evaluate(({dialog})=>{dialog.showOpenDialog=async()=>({canceled:true,filePaths:[]});});
 await page.getByRole('button',{name:'选择组件文件夹'}).click();
 await page.getByRole('button',{name:'选择组件文件夹'}).waitFor({state:'visible'});
 const broken=path.join(root,'wrong-pack');await fs.mkdir(broken);
 await fs.writeFile(path.join(broken,'ffmpeg.exe.gz'),'not a component');
 await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});},broken);
 await page.getByRole('button',{name:'选择组件文件夹'}).click();
 await page.getByRole('alert').filter({hasText:'恢复数据损坏'}).waitFor();
 assert.equal((await page.evaluate(()=>window.desktop.snapshot())).value.components.complete,false);
 await fs.access(path.join(root,'components')).then(()=>assert.fail('partial components published'),error=>assert.equal(error.code,'ENOENT'));
 report.checks.push('native dialog cancellation and invalid pack preserve blocked state and offer retry');
 await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});},pack);
 await page.getByRole('button',{name:'选择组件文件夹'}).click();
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
 const catalog=JSON.parse(await fs.readFile('electron/component-catalog.json','utf8'));
 for(const item of catalog.files){
  const data=await fs.readFile(path.join(root,'components',item.name));
  assert.equal(createHash('sha256').update(data).digest('hex'),item.sha256);
 }
 await page.screenshot({path:'test-results/component-ready-real.png'});
 report.checks.push('all ten actual components install, match reviewed SHA256 and unlock the packaged workspace');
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
 await page.getByRole('button',{name:'选择组件文件夹'}).click();
 await page.getByRole('heading',{name:'下载',exact:true}).waitFor({timeout:90000});
 report.checks.push('runtime component loss pauses active transfers before opening the repair gate; repair remains usable and preserves paused work');
 await page.getByRole('complementary',{name:'应用侧栏'}).getByRole('button',{name:'设置',exact:true}).click();
 await page.getByRole('navigation',{name:'设置分组'}).getByRole('button',{name:'关于',exact:true}).click();
 await page.getByRole('button',{name:'检查更新',exact:true}).click();
 await page.getByRole('status').filter({hasText:'当前为本地测试版'}).waitFor();
 await page.getByRole('heading',{name:'程序完整',exact:true}).waitFor();
 await page.screenshot({path:'test-results/release-about-real.png'});
 report.checks.push('update entry truthfully reports local-only release configuration');
 await quit(page);
 report.status='passed';console.log(report.checks.join('\n'));
}catch(error){report.status='failed';report.error=error.stack;throw error;}
finally{
 if(app)await app.close();
 server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
 await fs.writeFile('test-results/component-setup-real.json',JSON.stringify(report,null,2));
 const relative=path.relative(path.resolve('.runtime'),root);
 if(report.status==='passed'&&relative.startsWith('Nuvylen-onboarding-')&&!relative.includes(path.sep))
  await fs.rm(root,{recursive:true,force:true,maxRetries:5});
}
