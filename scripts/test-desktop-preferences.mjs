import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const packaged=process.argv.includes('--packaged'),root=await fs.mkdtemp(path.resolve('.runtime/preferences-ui-'));
const executablePath=packaged?path.resolve(process.env.NUVYLEN_TEST_EXE||'release/Nuvylen-0.1.2/Nuvylen.exe'):require('electron');
const server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/zip','Content-Length':1024*1024});const chunk=Buffer.alloc(16384,71);let sent=0;const timer=setInterval(()=>{sent+=chunk.length;res.write(chunk);if(sent>=1024*1024){clearInterval(timer);res.end();}},75);res.on('close',()=>clearInterval(timer));});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let app;
await fs.mkdir('test-results',{recursive:true});
const report={packaged,checks:[],screenshots:[],root};
async function launch(){return _electron.launch({executablePath,args:packaged?[]:['.'],env:{...process.env,NUVYLEN_DATA_DIR:root,NUVYLEN_DEV_URL:''},timeout:30000});}
try{
 app=await launch();let page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.getByRole('heading',{name:'开始之前，请阅读使用声明'}).waitFor();
 let snapshot=(await page.evaluate(()=>window.desktop.snapshot())).value;
 assert.equal(snapshot.settings.concurrentTasks,10);assert.equal(snapshot.settings.theme,'system');assert.equal(snapshot.settings.networkMode,'system');assert.equal(snapshot.settings.closeBehavior,'tray');assert.equal(snapshot.trayAvailable,true);
 const refused=await page.evaluate(()=>window.desktop.addTasks({items:[{url:'https://example.invalid/file.zip'}]}));assert.equal(refused.ok,false);assert.match(refused.error,/声明/);
 assert.equal(await page.getByRole('checkbox',{name:'我已阅读并同意使用声明'}).isDisabled(),true);
 assert.equal(await page.getByRole('button',{name:'同意并开始使用',exact:true}).isDisabled(),true);
 await page.screenshot({path:'test-results/first-use.png'});report.screenshots.push('first-use.png');
 await page.getByRole('region',{name:'使用声明全文'}).evaluate(el=>el.scrollTop=el.scrollHeight);
 await page.getByRole('checkbox',{name:'我已阅读并同意使用声明'}).check();await page.getByRole('button',{name:'同意并开始使用',exact:true}).click();
 const integrity=(await page.evaluate(()=>window.desktop.snapshot())).value.components;
 if(!integrity.complete){
  await page.getByRole('heading',{name:'完成首次运行准备',exact:true}).waitFor();
  await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});},path.resolve('.runtime/release-components'));
  await page.getByRole('button',{name:/^(选择组件文件夹|从本地安装)$/,exact:true}).click();
 }
 await page.getByRole('heading',{name:'下载',exact:true}).waitFor();report.checks.push('fresh defaults and mandatory versioned consent');
 await page.getByRole('complementary',{name:'应用侧栏'}).getByRole('button',{name:'设置',exact:true}).click();
 const nav=page.getByRole('navigation',{name:'设置分组'});
 assert.equal(await page.getByRole('combobox',{name:'关闭窗口行为'}).inputValue(),'tray');
 await nav.getByRole('button',{name:'来源页',exact:true}).click();
 for(const [domain,referer]of [['https://cdn-a.example','https://site-a.example/'],['https://cdn-b.example','https://site-b.example/']]){
  await page.getByRole('button',{name:'添加来源页',exact:true}).click();const dialog=page.getByRole('dialog',{name:'添加来源页'});
  await dialog.getByRole('textbox',{name:'视频所在网站',exact:true}).fill(referer);await dialog.getByRole('textbox',{name:'下载链接',exact:true}).fill(domain);await dialog.getByRole('button',{name:'保存规则'}).click();await dialog.waitFor({state:'hidden'});
 }
 await page.getByRole('button',{name:'编辑来源页 https://site-a.example/',exact:true}).click();
 await page.getByRole('textbox',{name:'视频所在网站',exact:true}).fill('https://site-a.example/watch?episode=1');await page.getByRole('button',{name:'保存规则'}).click();
 await page.getByRole('textbox',{name:'搜索来源页'}).fill('site-a');assert.equal(await page.locator('.managed-rule').count(),1);await page.getByRole('textbox',{name:'搜索来源页'}).fill('');
 await page.getByRole('checkbox',{name:'全选来源页',exact:true}).check();await page.screenshot({path:'test-results/source-manager.png'});report.screenshots.push('source-manager.png');
 await page.getByRole('button',{name:'删除所选',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'删除规则',exact:true}).click();await page.getByText('还没有保存来源页',{exact:true}).waitFor();
 const rule={origin:'https://cdn.example',directory:'/',referer:'https://site.example/'};
 assert.equal((await page.evaluate(rule=>window.desktop.saveSourceRule({rule}),rule)).ok,true);
 await page.getByRole('button',{name:'清空全部',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'清空来源页',exact:true}).click();await page.getByText('还没有保存来源页',{exact:true}).waitFor();report.checks.push('source add, edit, search, multi-delete and clear through UI');
 await nav.getByRole('button',{name:'问题反馈',exact:true}).click();await page.getByRole('textbox',{name:'问题描述'}).fill('自动化测试反馈：暂停后继续时出现了网络错误。');await page.getByRole('button',{name:'保存反馈单',exact:true}).click();await page.getByText('反馈单已保存到本机',{exact:true}).waitFor();
 const files=await fs.readdir(path.join(root,'feedback'));assert.equal(files.length,1);const feedback=JSON.parse(await fs.readFile(path.join(root,'feedback',files[0]),'utf8'));assert.equal(feedback.status,'local-only');assert.equal(feedback.tasks,undefined);report.checks.push('feedback is durable and honestly local-only');
 await page.screenshot({path:'test-results/feedback.png'});report.screenshots.push('feedback.png');
 await nav.getByRole('button',{name:'关于',exact:true}).click();await page.getByRole('heading',{name:'程序完整',exact:true}).waitFor();assert.equal(await page.getByText('下载引擎',{exact:true}).count(),0);assert.equal(await page.getByText('诊断日志',{exact:true}).count(),0);
 await page.screenshot({path:'test-results/program-integrity.png'});report.screenshots.push('program-integrity.png');report.checks.push('real component hashes checked, implementation details hidden');
 for(const size of [{width:1180,height:780},{width:900,height:620}]){
  await app.evaluate(({BrowserWindow},bounds)=>BrowserWindow.getAllWindows()[0].setBounds(bounds),size);
  for(const theme of ['light','dark']){
   await page.evaluate(async theme=>{const s=(await window.desktop.snapshot()).value;await window.desktop.saveSettings({...s.settings,theme});},theme);
   await page.waitForFunction(theme=>document.documentElement.dataset.theme===theme,theme);
   for(const group of ['常规','来源页','问题反馈','使用声明','关于']){
    await nav.getByRole('button',{name:group,exact:true}).click();
    await page.waitForTimeout(220);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'no horizontal page overflow');
    const file=`settings-${size.width}-${theme}-${group}.png`;await page.screenshot({path:'test-results/'+file,fullPage:true});report.screenshots.push(file);
   }
  }
 }
 const save=await page.evaluate(async root=>{const s=(await window.desktop.snapshot()).value;return window.desktop.saveSettings({...s.settings,saveDir:root+'/downloads',cacheDir:root+'/cache',networkMode:'direct',allowLocalNetwork:true,notifications:false,autoResume:false});},root);assert.equal(save.ok,true);
 const added=await page.evaluate(url=>window.desktop.addTasks({items:[{url,title:'tray-transfer.zip'}],startNow:true}),`http://127.0.0.1:${server.address().port}/file.zip`);assert.equal(added.ok,true);
 await page.waitForFunction(async()=>{const s=(await window.desktop.snapshot()).value;return s.tasks.some(t=>t.downloaded>0&&t.status==='downloading');});
 const before=(await page.evaluate(()=>window.desktop.snapshot())).value.tasks[0].downloaded;
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isVisible()),false);
 await page.waitForFunction(async before=>{const t=(await window.desktop.snapshot()).value.tasks[0];return t.status==='completed'||t.downloaded>before;},before);
 await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.show();w.focus();});report.checks.push('native X hides window and active transfer continues');
 const firstExit=new Promise(resolve=>app.process().once('exit',resolve));await page.evaluate(()=>window.desktop.quitApp());await firstExit;app=null;
 app=await launch();page=await app.firstWindow();await page.getByRole('heading',{name:'下载',exact:true}).waitFor();snapshot=(await page.evaluate(()=>window.desktop.snapshot())).value;assert.equal(snapshot.consent.required,false);assert.ok(['paused','completed'].includes(snapshot.tasks[0].status));report.checks.push('explicit exit safely saves work and consent survives restart');
 await page.evaluate(async()=>{const s=(await window.desktop.snapshot()).value;return window.desktop.saveSettings({...s.settings,closeBehavior:'exit'});});
 const exited=new Promise(resolve=>app.process().once('exit',resolve));await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close());await exited;app=null;report.checks.push('exit preference closes process instead of hiding');
 assert.deepEqual(errors,[]);report.status='passed';console.log(report.checks.join('\n'));
}catch(error){report.status='failed';report.error=error.stack;throw error;}
finally{if(app)await app.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await fs.writeFile('test-results/desktop-preferences.json',JSON.stringify(report,null,2));}
