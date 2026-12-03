import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {catalogs,languages,t} from '../shared/i18n.mjs';

const server=await createServer({server:{host:'127.0.0.1',port:5187,strictPort:true}});
await server.listen();
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
const context=await browser.newContext({viewport:{width:1180,height:780},locale:'zh-CN',reducedMotion:'reduce'});
const errors=[],report={passed:false,languages:[],checks:[],screenshots:[]};
const page=await context.newPage();
page.on('pageerror',error=>errors.push(error.message));
await page.addInitScript(()=>{
 const preferredLanguages=['zh-CN'];
 const settings={saveDir:'C:/Preview/Downloads',cacheDir:'C:/Preview/Cache',concurrentTasks:10,threads:0,globalConnections:0,networkMode:'direct',closeBehavior:'tray',collision:'rename',retries:5,timeout:30,speedLimit:0,quality:'best',output:'mp4',transcode:false,cleanup:true,autoStart:true,autoResume:false,notifications:true,theme:'light',pageSize:25,proxy:'',userAgent:'Mozilla/5.0',allowLocalNetwork:false};
 let language={preference:'zh-Hans',resolved:'zh-Hans',preferredLanguages},consent={required:false,version:'2026-12-01',acceptedAt:'2026-12-02T12:00:00Z'};
 let changed=()=>{};
 const tasks=['downloading','paused','failed','completed','completed'].map((status,i)=>({id:String(i),url:`https://cdn.example/${i}.m3u8`,title:'index',status,kind:i===4?'file':'hls',createdAt:1700000000000,progress:36,downloaded:52428800,total:104857600,speed:3145728,duration:60,outputPath:`C:/Preview/index (${i+1}).${i===4?'zip':'mp4'}`,fileState:i===4?'missing':'available',error:i===2?'服务器拒绝访问（403）。请检查授权信息。':'',logs:[],saveDir:settings.saveDir,sourceHost:'cdn.example'}));
 window.__actions=[];
 window.desktop={
  snapshot:async()=>({ok:true,value:{tasks,settings,language,consent,sourcePages:[{origin:'https://cdn.example',directory:'/',referer:'https://example.com/watch'}],components:{complete:!window.__setup,total:3,missing:window.__setup?3:0,repairing:false},trayAvailable:true,desktop:true,version:'0.1.2'}}),
  onChange:callback=>{changed=callback;window.__changed=callback;return()=>{};},
  onComponentProgress:()=>()=>{},
  saveLanguage:async preference=>{language={preference,resolved:preference==='system'?'zh-Hans':preference,preferredLanguages};queueMicrotask(changed);return {ok:true,value:language};},
  saveSettings:async next=>{Object.assign(settings,next);return {ok:true,value:settings};},
  programStatus:async()=>({ok:true,value:{complete:true,total:3,missing:0}}),
  checkUpdates:async()=>({ok:true,value:{state:'current',message:'当前已是最新版本。'}}),
  taskDetails:async id=>({ok:true,value:{...tasks.find(t=>t.id===id),referer:'https://example.com/watch'}}),
  taskAction:async input=>{window.__actions.push(input);return {ok:true,value:true};},
  acceptTerms:async input=>{window.__actions.push(input);return{ok:true,value:consent};},
  inspect:async()=>({ok:false,error:'服务器拒绝访问（403）。请检查授权信息。'}),
  addTasks:async input=>{window.__actions.push(input);return{ok:true,value:['new']};},
 };
 window.__firstUse=()=>{consent={...consent,required:true};changed();};
 window.__componentSetup=()=>{consent={...consent,required:false};window.__setup=true;changed();};
});
const text=(key,lang)=>t(key,[],lang);
const shot=async name=>{const file=`test-results/i18n-${name}.png`;await page.screenshot({path:file});report.screenshots.push(file);};
async function bounds(label){
 const overflow=await page.evaluate(()=>({document:document.documentElement.scrollWidth>innerWidth+1,height:document.documentElement.scrollHeight>innerHeight+1,controls:[...document.querySelectorAll('button,select,input,textarea')].filter(el=>{
  const b=el.getBoundingClientRect();return b.width&&b.height&&(b.left< -1||b.right>innerWidth+1);
 }).map(el=>el.getAttribute('aria-label')||el.textContent)}));
 assert.equal(overflow.document,false,label+' document horizontal overflow');
 assert.deepEqual(overflow.controls,[],label+' controls in window');
 const dialogs=await page.locator('.dialog').evaluateAll(items=>items.map(el=>{
  const header=el.querySelector('.dialog-header').getBoundingClientRect(),footer=el.querySelector('.dialog-footer')?.getBoundingClientRect();
  return header.top>=-1&&(!footer||footer.bottom<=innerHeight+1);
 }));
 assert.ok(dialogs.every(Boolean),label+' dialog header and actions stay inside the window');
}
async function selectLanguage(id){await page.getByRole('combobox',{name:'Language',exact:true}).selectOption(id);await page.waitForFunction(id=>document.documentElement.lang===id,id);}
try{
 await page.goto('http://127.0.0.1:5187');await page.waitForLoadState('networkidle');
 await page.getByRole('heading',{name:'下载',exact:true}).waitFor();
 for(const {id}of languages){
  await page.locator('.side-settings').click();await selectLanguage(id);
  assert.equal(await page.locator('.settings-heading h2').textContent(),text('常规',id));
  for(const group of ['download','storage','network','sources','feedback','legal','advanced','general']){
   await page.locator('.settings-nav button').nth(['general','download','storage','network','sources','feedback','legal','advanced'].indexOf(group)).click();
   await bounds(id+' settings '+group);
   // Filenames/URLs/user content may contain Chinese; app-owned static copy must not.
   if(id!=='zh-Hans'&&id!=='zh-Hant'&&id!=='ja'){
    const mixed=await page.locator('.settings-content').innerText();
    assert.ok(!/\p{Script=Han}/u.test(mixed.replace(/简体中文|繁體中文|日本語/g,'')),`${id}: Chinese settings copy: ${mixed}`);
   }
  }
  await shot(id+'-settings');
  await page.locator('.sidebar-rail nav button').first().click();
  await page.getByRole('button',{name:text('新建下载',id),exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('textbox',{name:text('资源链接',id),exact:true}).fill('https://example.com/video.m3u8?token=preserve');
  await dialog.getByRole('textbox',{name:text('文件名',id),exact:true}).fill('中文_日本語_한국어 {1}');
  await dialog.getByRole('button',{name:new RegExp(text('高级选项',id))}).click();
  // Live switch while the dialog is open must preserve its DOM, focus and data.
  await dialog.getByRole('textbox',{name:text('文件名',id),exact:true}).evaluate(el=>{el.dataset.identity='preserved';el.focus();el.setSelectionRange(3,3);});
  const next=id==='en'?'ja':'en';
  await page.evaluate(next=>window.desktop.saveLanguage(next),next);
  await page.waitForFunction(id=>document.documentElement.lang===id,next);
  const filename=dialog.locator('[data-identity="preserved"]');
  assert.equal(await filename.inputValue(),'中文_日本語_한국어 {1}');
  assert.deepEqual(await filename.evaluate(el=>[el===document.activeElement,el.selectionStart]),[true,3]);
  assert.equal(await dialog.getByRole('textbox',{name:text('资源链接',next),exact:true}).inputValue(),'https://example.com/video.m3u8?token=preserve');
  await page.evaluate(id=>window.desktop.saveLanguage(id),id);
  await page.waitForFunction(id=>document.documentElement.lang===id,id);
  assert.deepEqual(await filename.evaluate(el=>[el===document.activeElement,el.selectionStart]),[true,3]);
  await bounds(id+' new dialog');await shot(id+'-dialog');
  await dialog.locator('.dialog-header button').click();
  await page.locator('.sidebar-rail nav button').first().click();
  await page.getByRole('checkbox',{name:text('全选本页',id),exact:true}).check();
  const before=await page.locator('.task-row input:checked').count();
  await page.evaluate(id=>window.desktop.saveLanguage(id),id);
  await page.waitForFunction(id=>document.documentElement.lang===id,id);
  assert.equal(await page.locator('.task-row input:checked').count(),before);
  await bounds(id+' selection');await shot(id+'-downloads');
  assert.deepEqual(await page.evaluate(()=>window.__actions),[],'Switching language does not dispatch download actions');
  await page.getByRole('button',{name:text('查看原因',id),exact:true}).click();
  await page.getByRole('heading',{name:text('服务器拒绝访问',id),exact:true}).waitFor();
  await page.getByRole('button',{name:text('补充来源页',id),exact:true}).waitFor();
  await page.getByRole('dialog').locator('.dialog-header button').click();
  await page.locator('.sidebar-rail nav button').nth(1).click();await bounds(id+' completed');
  await page.getByText(text('文件已删除或找不到',id),{exact:true}).waitFor();
  report.languages.push(id);
 }
 await page.evaluate(()=>window.__firstUse());
 for(const {id}of languages){
  await selectLanguage(id);await bounds(id+' terms');
  await page.getByRole('heading',{name:text('开始之前，请阅读使用声明',id),exact:true}).waitFor();
  assert.equal(await page.locator('.legal-copy section').count(),6);
  await page.locator('.terms-scroll').evaluate(el=>el.scrollTop=el.scrollHeight);
  await page.getByRole('checkbox').check();
 }
 await shot('de-terms');
 await page.evaluate(()=>window.__componentSetup());
 for(const {id}of languages){await selectLanguage(id);await bounds(id+' component setup');await page.getByRole('heading',{name:text('完成首次运行准备',id),exact:true}).waitFor();}
 await shot('de-components');
 await page.setViewportSize({width:900,height:620});await bounds('minimum component window');await shot('minimum-components');
 await page.evaluate(()=>{window.__setup=false;window.__changed();});
 for(const theme of ['light','dark']){
  await page.evaluate(async theme=>{const s=(await window.desktop.snapshot()).value;await window.desktop.saveSettings({...s.settings,theme});window.__changed();},theme);
  for(const {id}of languages){
   await page.locator('.side-settings').click();
   await page.locator('.settings-nav button').first().click();
   await selectLanguage(id);
   for(let group=0;group<8;group++){
    await page.locator('.settings-nav button').nth(group).click();await bounds(`${id} ${theme} minimum settings ${group}`);
   }
   await page.locator('.settings-nav button').nth(3).click();
   await page.getByRole('combobox',{name:text('连接方式',id),exact:true}).selectOption('system');
   const confirm=page.getByRole('dialog',{name:text('启用代理？',id),exact:true});
   await confirm.waitFor();await bounds(`${id} proxy confirmation`);
   await confirm.getByRole('button',{name:text('取消',id),exact:true}).click();
   await page.locator('.settings-nav button').nth(4).click();
   await page.getByRole('button',{name:text('添加来源页',id),exact:true}).click();
   const editor=page.getByRole('dialog',{name:text('添加来源页',id),exact:true});
   await editor.getByRole('textbox',{name:text('视频所在网站',id),exact:true}).fill('https://example.com/watch');
   await bounds(`${id} ${theme} minimum source editor`);
   await editor.locator('.dialog-header button').click();
   await page.locator('.sidebar-rail nav button').first().click();await bounds(`${id} ${theme} minimum downloads`);
   const alignment=await page.locator('.row-actions').evaluateAll(items=>items.map(el=>el.getBoundingClientRect().left));
   assert.ok(alignment.every(x=>Math.abs(x-alignment[0])<1),`${id} action columns align`);
   await page.getByRole('button',{name:text('新建下载',id),exact:true}).click();
   await bounds(`${id} ${theme} minimum download dialog`);
   if(id==='de'){await shot(`${id}-minimum-${theme}-dialog`);}
   await page.getByRole('dialog').locator('.dialog-header button').click();
   if(id==='de')await shot(`${id}-minimum-${theme}-downloads`);
  }
 }
 assert.deepEqual(errors,[]);
 report.checks.push('9 locales × all 8 settings groups','live dialog keeps input DOM, caret, URL and filename','live selection and zero download side effects','localized recovery actions and missing-file states','all 6 terms sections and initial language picker','component setup in 9 languages','all locales at minimum window in light/dark themes, aligned task actions and localized proxy confirmation');
 report.passed=true;
}finally{
 await fs.writeFile('test-results/i18n-ui.json',JSON.stringify({...report,errors},null,2)+'\n');
 await browser.close();await server.close();
}
console.log(JSON.stringify(report,null,2));
