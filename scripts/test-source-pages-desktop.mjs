import {_electron} from 'playwright';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {Store,defaults} from '../electron/core.mjs';
import {acceptTerms,TERMS_VERSION} from '../shared/usage-terms.mjs';
import {saveLanguage} from '../electron/language.mjs';
import {languages,t} from '../shared/i18n.mjs';

const require=createRequire(import.meta.url);
const root=await fs.mkdtemp(path.resolve('.runtime/source-pages-desktop-'));
const report={passed:false,checks:[],screenshots:[],packaged:Boolean(process.env.NUVYLEN_TEST_EXE)};
const seed=new Store(root,defaults(root));
seed.saveSettings({...seed.settings,networkMode:'direct',allowLocalNetwork:true,notifications:false,autoResume:false,theme:'light',retries:0,timeout:10});
acceptTerms(seed,{version:TERMS_VERSION,accepted:true,readToEnd:true});
saveLanguage(seed,'zh-Hans',['zh-CN']);seed.close();
const payload=Buffer.alloc(256*1024+7,83),requests=[];
const homepage='https://www.website.example/',pageSource='http://play.website.example/watch?id=42',repaired='https://repair.website.example/watch?id=7';
let app,page;
const server=http.createServer((req,res)=>{
 requests.push({url:req.url,referer:req.headers.referer});
 const url=new URL(req.url,'http://localhost');
 const expected=url.pathname.startsWith('/private/')?pageSource:url.pathname.startsWith('/failure/')?repaired:homepage;
 if(req.headers.referer!==expected){res.writeHead(403);res.end('source page required');return;}
 const match=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
 const start=match?Number(match[1]):0,end=match&&match[2]?Math.min(Number(match[2]),payload.length-1):payload.length-1;
 res.writeHead(match?206:200,{'Content-Type':'application/octet-stream','Content-Length':end-start+1,'Accept-Ranges':'bytes',ETag:'"source-fixture"',...(match?{'Content-Range':`bytes ${start}-${end}/${payload.length}`}:{})});
 res.end(req.method==='HEAD'?undefined:payload.subarray(start,end+1));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin=`http://127.0.0.1:${server.address().port}`;
const snapshot=async()=>(await page.evaluate(()=>window.desktop.snapshot())).value;
async function ipc(name,input){
 const result=await page.evaluate(async({name,input})=>window.desktop[name](input),{name,input});
 assert.equal(result.ok,true,`${name}: ${result.error}`);return result.value;
}
async function language(id){
 await ipc('saveLanguage',id);await page.waitForFunction(id=>document.documentElement.lang===id,id);
}
async function waitSnapshot(predicate){
 const deadline=Date.now()+30000;
 do{
  const state=await snapshot();
  if(predicate(state))return state;
  await new Promise(resolve=>setTimeout(resolve,50));
 }while(Date.now()<deadline);
 throw new Error('Timed out waiting for desktop state');
}
async function waitTask(id,status){
 const state=await waitSnapshot(state=>state.tasks.find(task=>task.id===id)?.status===status);
 const task=state.tasks.find(task=>task.id===id);
 assert.equal(task.status,status,'task remains in the expected state after the wait');
 if(status==='completed')assert.deepEqual(await fs.readFile(task.outputPath),payload);
 return task;
}
async function newDownload(url,website,{directory=false}={}){
 await page.getByRole('button',{name:'新建下载',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'新建下载',exact:true});
 await dialog.getByRole('textbox',{name:'资源链接',exact:true}).fill(url);
 await dialog.getByRole('button',{name:/高级选项/}).click();
 if(website!==undefined)await dialog.getByRole('textbox',{name:'视频所在网站',exact:true}).fill(website);
 if(directory){
  await dialog.getByRole('button',{name:'调整生效范围',exact:true}).click();
  await dialog.getByRole('combobox',{name:'生效范围',exact:true}).selectOption('directory');
 }
 return dialog;
}
try{
 app=await _electron.launch({executablePath:process.env.NUVYLEN_TEST_EXE||require('electron'),args:process.env.NUVYLEN_TEST_EXE?[]:['.'],env:{...process.env,NUVYLEN_DATA_DIR:root,NUVYLEN_DEV_URL:''},timeout:45000});
 page=await app.firstWindow();const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.waitForLoadState('domcontentloaded');
 if(!(await snapshot()).components.complete){
  await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});},path.resolve('.runtime/release-components'));
  const s=await snapshot();
  await page.getByRole('button',{name:s.components.downloadConfigured?'从本地安装':'选择组件文件夹',exact:true}).click();
 }
 await page.getByRole('heading',{name:'下载',exact:true}).waitFor({timeout:90000});
 for(const {id}of languages){
  await language(id);await page.locator('.side-settings').click();
  await page.locator('.settings-nav button').nth(4).click();
  await page.getByRole('button',{name:t('添加来源页',[],id),exact:true}).click();
  const dialog=page.getByRole('dialog');
  assert.equal(await dialog.getByRole('textbox').count(),2,'two ordinary fields');
  const site=dialog.getByRole('textbox',{name:t('视频所在网站',[],id),exact:true});
  await site.pressSequentially(`www.${id.toLowerCase()}.example`);
  assert.equal(await site.evaluate(el=>el===document.activeElement),true,'typing keeps focus');
  await dialog.getByRole('textbox',{name:t('下载链接',[],id),exact:true}).fill(`https://cdn.${id.toLowerCase()}.example/library/file.m3u8?sign=never-save-me`);
  assert.equal(await site.inputValue(),`https://www.${id.toLowerCase()}.example/`);
  await dialog.getByRole('button',{name:t('高级选项',[],id),exact:true}).click();
  await dialog.getByRole('combobox',{name:t('生效范围',[],id),exact:true}).selectOption('directory');
  assert.equal(await dialog.evaluate(el=>{
   const header=el.querySelector('.dialog-header').getBoundingClientRect(),footer=el.querySelector('.dialog-footer').getBoundingClientRect();
   return header.top>=0&&footer.bottom<=innerHeight+1;
  }),true,'source modal stays within the window after scrolling the rules list');
  const shot=`test-results/source-form-${id}.png`;
  await page.screenshot({path:shot});report.screenshots.push(shot);
  await dialog.getByRole('button',{name:t('保存规则',[],id),exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  const rule=(await snapshot()).sourcePages.find(item=>item.origin===`https://cdn.${id.toLowerCase()}.example`);
  assert.deepEqual(rule,{origin:`https://cdn.${id.toLowerCase()}.example`,directory:'/library/',referer:`https://www.${id.toLowerCase()}.example/`});
 }
 report.checks.push('all nine languages: two-field source editor, shorthand completion, full signed link extraction, advanced scope, real IPC persistence, stable typing and modal visibility after list scrolling');
 await language('zh-Hans');
 await page.getByRole('button',{name:'编辑来源页 https://www.zh-hans.example/',exact:true}).click();
 const editor=page.getByRole('dialog');
 await editor.getByRole('textbox',{name:'视频所在网站',exact:true}).fill('www.changed.example/play?id=1');
 await editor.getByRole('button',{name:'保存规则',exact:true}).click();
 await editor.waitFor({state:'hidden'});
 const edited=(await snapshot()).sourcePages.find(rule=>rule.origin==='https://cdn.zh-hans.example');
 assert.equal(edited.directory,'/library/');assert.equal(edited.referer,'https://www.changed.example/play?id=1');
 await page.getByRole('checkbox',{name:'全选来源页',exact:true}).check();
 await page.getByRole('button',{name:'删除所选',exact:true}).click();
 await page.getByRole('dialog').getByRole('button',{name:'删除规则',exact:true}).click();
 assert.equal((await snapshot()).sourcePages.length,0);
 report.checks.push('existing directories survive ordinary edits; multiselect removal remains functional');
 await page.locator('.sidebar-rail nav button').first().click();
 const signed=origin+'/media/first.bin?signature=a%2Bb%2Fc%3D';
 let dialog=await newDownload(signed,'www.website.example');
 assert.equal(await dialog.getByRole('checkbox',{name:'下载成功后记住此网站',exact:true}).isChecked(),true);
 assert.equal((await snapshot()).sourcePages.length,0,'not remembered before success');
 await page.screenshot({path:'test-results/source-new-download.png'});report.screenshots.push('test-results/source-new-download.png');
 await dialog.getByRole('button',{name:'开始下载',exact:true}).click();
 await waitSnapshot(state=>state.tasks.length===1);
 const first=(await snapshot()).tasks[0];
 await waitTask(first.id,'completed');
 assert.equal(first.url,signed);
 await waitSnapshot(state=>state.sourcePages.some(rule=>rule.origin===origin));
 assert.deepEqual((await snapshot()).sourcePages,[{origin,directory:'/',referer:homepage}]);
 assert.ok(requests.some(req=>req.url==='/media/first.bin?signature=a%2Bb%2Fc%3D'&&req.referer===homepage));
 dialog=await newDownload(origin+'/other/second.bin');
 assert.equal(await dialog.getByRole('textbox',{name:'视频所在网站',exact:true}).inputValue(),homepage);
 await dialog.getByRole('button',{name:'开始下载',exact:true}).click();
 await waitSnapshot(state=>state.tasks.length===2);
 await waitTask((await snapshot()).tasks[0].id,'completed');
 report.checks.push('homepage shorthand becomes a real Referer; complete signed request reaches server; success is byte-for-byte correct; later download reuses website without reentry');
 const add=await ipc('addTasks',{items:[{url:origin+'/private/third.bin'}],headers:{Referer:pageSource},rememberSourcePage:'auto',startNow:true});
 await waitTask(add[0],'completed');
 await waitSnapshot(state=>state.sourcePages.some(rule=>rule.directory==='/private/'));
 assert.equal((await snapshot()).sourcePages.find(rule=>rule.directory==='/private/').referer,pageSource);
 const fail=await ipc('addTasks',{items:[{url:origin+'/failure/fourth.bin'}],headers:{Referer:'wrong.website.example/watch'},rememberSourcePage:'auto',startNow:true});
 await waitTask(fail[0],'failed');
 assert.equal((await snapshot()).sourcePages.some(rule=>rule.directory==='/failure/'),false);
 await ipc('updateTaskHeaders',{id:fail[0],referer:'repair.website.example/watch?id=7',rememberSourcePage:true});
 await waitTask(fail[0],'completed');
 await waitSnapshot(state=>state.sourcePages.some(rule=>rule.directory==='/failure/'));
 assert.equal((await snapshot()).sourcePages.find(rule=>rule.directory==='/failure/').referer,repaired);
 report.checks.push('playback-page queries survive success memory; failed transfers do not save rules; repairing with a bare website succeeds and remembers its exact query');
 dialog=await newDownload(origin+'/batch/a.bin\n'+origin+'/batch/b.bin','www.website.example',{directory:true});
 await dialog.getByRole('button',{name:'开始下载',exact:true}).click();
 await waitSnapshot(state=>state.tasks.length===6);
 const batch=(await snapshot()).tasks.filter(task=>task.url.includes('/batch/'));
 for(const task of batch)await waitTask(task.id,'completed');
 await waitSnapshot(state=>state.sourcePages.some(rule=>rule.directory==='/batch/'));
 assert.equal((await snapshot()).sourcePages.find(rule=>rule.directory==='/batch/').referer,homepage);
 report.checks.push('batch downloads infer each resource scope without an extra download-domain field');
 dialog=await newDownload(origin+'/conflict/fifth.bin','different.website.example');
 await dialog.getByText('此范围已有其他来源页，已保留原规则。本次下载不受影响。',{exact:true}).waitFor();
 await page.screenshot({path:'test-results/source-conflict.png'});report.screenshots.push('test-results/source-conflict.png');
 await dialog.getByRole('button',{name:'取消',exact:true}).click();
 const conflict=await ipc('addTasks',{items:[{url:origin+'/private/conflict.bin'}],headers:{Referer:pageSource},rememberSourcePage:'host',startNow:true});
 await waitTask(conflict[0],'completed');
 assert.equal((await snapshot()).sourcePages.find(rule=>rule.directory==='/').referer,homepage);
 report.checks.push('shared-server conflicts are visible and automatic success cannot overwrite a saved website');
 const before=structuredClone((await snapshot()).sourcePages);
 const exited=new Promise(resolve=>app.process().once('exit',resolve));await page.evaluate(()=>window.desktop.quitApp());await exited;app=null;
 const stored=new Store(root,defaults(root));
 try{assert.deepEqual(stored.sourcePages.map(rule=>({...rule})),before);}finally{stored.close();}
 assert.deepEqual(errors,[]);report.passed=true;
}catch(error){report.error=error.stack;throw error;}
finally{
 if(app)await app.close();
 server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
 await fs.mkdir('test-results',{recursive:true});await fs.writeFile('test-results/source-pages-desktop.json',JSON.stringify(report,null,2)+'\n');
 if(report.passed&&path.dirname(root)===path.resolve('.runtime')&&path.basename(root).startsWith('source-pages-desktop-'))await fs.rm(root,{recursive:true,force:true,maxRetries:5});
}
console.log(JSON.stringify(report,null,2));
