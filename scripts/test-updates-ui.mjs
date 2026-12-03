import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {languages,t} from '../shared/i18n.mjs';
const server=await createServer({server:{host:'127.0.0.1',port:5189,strictPort:true}});
await server.listen();
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
const context=await browser.newContext({viewport:{width:1180,height:780},reducedMotion:'reduce'});
const page=await context.newPage(),errors=[],report={passed:false,checks:[],screenshots:[]};
page.on('pageerror',error=>errors.push(error.message));
await page.addInitScript(()=>{
 let changed=()=>{},language={preference:'en',resolved:'en',preferredLanguages:['en-US']};
 const settings={saveDir:'C:/Preview/Downloads',cacheDir:'C:/Preview/Cache',concurrentTasks:10,threads:0,globalConnections:0,networkMode:'system',closeBehavior:'tray',collision:'rename',retries:5,timeout:30,speedLimit:0,quality:'best',output:'mp4',transcode:false,cleanup:true,autoStart:true,autoResume:false,notifications:true,autoCheckUpdates:true,theme:'light',pageSize:25,proxy:'',userAgent:'Mozilla/5.0',allowLocalNetwork:false};
 const tasks=Array.from({length:30},(_,i)=>({id:String(i),title:'file '+i,status:'paused',kind:'file',url:'https://example.invalid/file.zip',createdAt:0,progress:25,downloaded:1024,total:4096,speed:0,duration:0,outputPath:'',error:'',logs:[],saveDir:settings.saveDir,sourceHost:'example.invalid'}));
 const release={state:'available',version:'v0.2.0',summary:'# Release notes\n<script>window.__unsafe = true</script>\n'+'Long release notes '.repeat(200),checking:false,noticeVisible:true,lastChecked:1800000000000};
 window.__updateActions=[];window.__taskActions=[];
 window.__resetUpdate=()=>{Object.assign(release,{noticeVisible:true,ignored:false});changed();};
 window.desktop={
  snapshot:async()=>({ok:true,value:{tasks,settings,language,updates:release,sourcePages:[],consent:{required:false,version:'2026-12-03'},components:{complete:true,missing:0,total:3},desktop:true,version:'0.1.2'}}),
  onChange:callback=>{changed=callback;return()=>{};},
  saveLanguage:async locale=>{language={...language,preference:locale,resolved:locale};changed();return{ok:true,value:language};},
  saveSettings:async next=>{Object.assign(settings,next);changed();return{ok:true,value:settings};},
  programStatus:async()=>({ok:true,value:{complete:true,missing:0,total:3}}),
  checkUpdates:async()=>{changed();return{ok:true,value:release};},
  updateAction:async input=>{window.__updateActions.push(input);release.noticeVisible=false;release.ignored=input.action==='ignore';changed();return{ok:true,value:release};},
  openUpdatePage:async version=>{window.__updateActions.push({action:'open',version});return{ok:true};},
  taskAction:async input=>{window.__taskActions.push(input);return{ok:true};},
 };
});
async function bounds(label){
 const failures=await page.evaluate(()=>[...document.querySelectorAll('button,select,input,.update-notice')].filter(el=>{
  const b=el.getBoundingClientRect();return b.width&&b.height&&(b.left<0||b.right>innerWidth+1);
 }).map(el=>el.getAttribute('aria-label')||el.textContent));
 assert.deepEqual(failures,[],label);
 if(!await page.locator('.settings-page').count())assert.equal(await page.evaluate(()=>document.documentElement.scrollHeight>innerHeight+1),false,label+' outer scroll');
}
const shot=async name=>{const file=`test-results/updates-${name}.png`;await page.screenshot({path:file});report.screenshots.push(file);};
try{
 await page.goto('http://127.0.0.1:5189');await page.waitForLoadState('networkidle');
 for(const theme of ['light','dark']){
  await page.evaluate(async theme=>{const s=(await window.desktop.snapshot()).value;await window.desktop.saveSettings({...s.settings,theme});},theme);
  await page.setViewportSize({width:900,height:620});
  for(const {id}of languages){
   await page.evaluate(async id=>{await window.desktop.saveLanguage(id);window.__resetUpdate();},id);
   await page.waitForFunction(id=>document.documentElement.lang===id,id);
   await page.locator('.update-notice').waitFor();await bounds(`${id} ${theme} notice`);
   await page.getByRole('button',{name:t('查看更新',[],id),exact:true}).click();
   const dialog=page.getByRole('dialog');await dialog.waitFor();await bounds(`${id} ${theme} details`);
   assert.match(await dialog.locator('.release-notes').textContent(),/<script>/);
   assert.equal(await page.evaluate(()=>window.__unsafe),undefined);
   await dialog.locator('.release-notes').focus();
   await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
   await page.getByRole('button',{name:t('查看更新',[],id),exact:true}).click();
   await page.getByRole('button',{name:t('忽略此版本',[],id),exact:true}).click();
   await page.locator('.update-notice').waitFor({state:'detached'});
   await page.locator('.side-settings').click();
   await page.locator('.settings-nav button').last().click();
   await bounds(`${id} ${theme} settings`);
   const automatic=page.getByRole('switch',{name:t('自动检查更新',[],id),exact:true});
   await automatic.click();await automatic.click();
   await page.getByRole('button',{name:t('检查更新',[],id),exact:true}).click();
   await page.getByRole('button',{name:t('查看更新',[],id),exact:true}).click();
   await page.getByRole('button',{name:t('前往下载',[],id),exact:true}).click();
   await page.locator('.sidebar-rail nav button').first().click();
   await page.evaluate(()=>window.__resetUpdate());
   await page.getByRole('button',{name:t('稍后提醒',[],id),exact:true}).click();
   await page.locator('.update-notice').waitFor({state:'detached'});
  }
 }
 for(const locale of ['zh-Hans','en']){
  await page.setViewportSize({width:1180,height:780});
  await page.evaluate(async locale=>{await window.desktop.saveLanguage(locale);const s=(await window.desktop.snapshot()).value;await window.desktop.saveSettings({...s.settings,theme:'light'});window.__resetUpdate();},locale);
  await shot(`${locale}-notice`);
  await page.getByRole('button',{name:t('查看更新',[],locale),exact:true}).click();await shot(`${locale}-details`);
  await page.keyboard.press('Escape');
 }
 assert.deepEqual(errors,[]);
 const actions=await page.evaluate(()=>({updates:window.__updateActions,tasks:window.__taskActions}));
 assert.deepEqual(actions.tasks,[]);
 assert.equal(actions.updates.filter(x=>x.action==='open').length,18);
 assert.ok(actions.updates.filter(x=>x.action==='open').every(x=>x.version==='v0.2.0'));
 report.passed=true;report.checks=['nine languages × two themes at 900×620','notice, dismiss, skip, manual rediscovery, specific version download','settings opt out switch','plain-text remote notes and no HTML execution','keyboard escape and focusable scrolling notes','zero download-task mutations'];
}finally{await browser.close();await server.close();await fs.writeFile('test-results/updates-ui.json',JSON.stringify(report,null,2));}
console.log(JSON.stringify(report,null,2));
