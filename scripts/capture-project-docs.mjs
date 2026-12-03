import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {chromium} from 'playwright';
import {t} from '../shared/i18n.mjs';

// Render the current UI with isolated, synthetic data. Never load a user profile,
// launch a transfer, or expose personal URLs in project screenshots.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const edge=process.env.NUVYLEN_SCREENSHOT_BROWSER||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const server=await createServer({root,server:{host:'127.0.0.1',port:0}});
let browser;
const errors=[],screenshots=[];
try{
 await fs.mkdir(path.join(root,'docs/assets'),{recursive:true});
 await server.listen();
 browser=await chromium.launch({headless:true,executablePath:edge});
 const context=await browser.newContext({viewport:{width:1180,height:780},locale:'zh-CN',reducedMotion:'reduce'});
 const page=await context.newPage();
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  const settings={saveDir:'C:/Downloads',cacheDir:'C:/Nuvylen/Cache',concurrentTasks:10,threads:0,globalConnections:0,networkMode:'system',closeBehavior:'tray',collision:'rename',retries:5,timeout:30,speedLimit:0,quality:'best',output:'mp4',transcode:false,cleanup:true,autoStart:true,autoResume:false,notifications:true,theme:'light',pageSize:25,proxy:'',userAgent:'Mozilla/5.0',allowLocalNetwork:false};
  let language={preference:'zh-Hans',resolved:'zh-Hans',preferredLanguages:['zh-CN']};
  let changed=()=>{};
  const MiB=1024*1024;
  const examples=[
   ['a','Coastline.mp4','hls','paused',68,160],
   ['b','Field-notes.pdf','file','paused',42,12],
   ['c','Sample-archive.zip','file','queued',0,64],
   ['d','Morning-light.mp4','hls','completed',100,216],
   ['e','Nuvylen-guide.pdf','file','completed',100,3.2],
   ['f','Piano-study.mp3','file','completed',100,8.4],
  ];
  const tasks=examples.map(([id,name,kind,status,progress,size])=>({
   id,url:`https://downloads.example.com/${name}`,title:name,fileName:name,
   kind,status,progress,createdAt:1796256000000,downloaded:Math.round(size*MiB*progress/100),
   total:Math.round(size*MiB),speed:0,duration:0,outputPath:`C:/Downloads/${name}`,
   output:name.endsWith('.mp4')?'mp4':'',contentType:name.endsWith('.mp3')?'audio/mpeg':name.endsWith('.pdf')?'application/pdf':name.endsWith('.zip')?'application/zip':'video/mp4',
   fileState:'available',error:'',logs:[],saveDir:settings.saveDir,sourceHost:'downloads.example.com',
   cacheCleaned:status==='completed',networkMode:'system'
  }));
  window.__documentationActions=[];
  const forbidden=async()=>{window.__documentationActions.push('unexpected mutation');throw new Error('Documentation fixtures cannot perform task actions.');};
  window.desktop={
   snapshot:async()=>({ok:true,value:{tasks,settings,language,consent:{required:false,version:'2026-12-01',acceptedAt:null},sourcePages:[],components:{complete:true,total:10,missing:0,repairing:false},trayAvailable:true,desktop:true,version:'0.1.2'}}),
   onChange:callback=>{changed=callback;return()=>{};},
   onComponentProgress:()=>()=>{},
   saveLanguage:async preference=>{language={...language,preference,resolved:preference==='system'?'zh-Hans':preference};queueMicrotask(changed);return{ok:true,value:language};},
   saveSettings:async next=>{Object.assign(settings,next);queueMicrotask(changed);return{ok:true,value:settings};},
   checkTaskFiles:async ids=>({ok:true,value:tasks.filter(task=>ids.includes(task.id)).map(task=>({id:task.id,outputPath:task.outputPath,state:'available'}))}),
   taskAction:forbidden,addTasks:forbidden,inspect:forbidden,
   programStatus:async()=>({ok:true,value:{complete:true,total:10,missing:0}})
  };
 });
 await page.goto(server.resolvedUrls.local[0]);
 await page.waitForLoadState('networkidle');
 await page.getByRole('heading',{name:'下载',exact:true}).waitFor();
 async function shot(name){
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'No horizontal overflow');
  const file=`docs/assets/${name}.png`;
  await page.screenshot({path:path.join(root,file)});
  screenshots.push(file);
 }
 for(const locale of ['zh-Hans','en']){
  await page.evaluate(async locale=>window.desktop.saveLanguage(locale),locale);
  await page.waitForFunction(locale=>document.documentElement.lang===locale,locale);
  await page.locator('.sidebar-rail nav button').first().click();
  await page.getByRole('heading',{name:t('下载',[],locale),exact:true}).waitFor();
  assert.equal(await page.locator('.task-row').count(),3);
  await shot(`downloads.${locale}`);
  await page.locator('.sidebar-rail nav button').nth(1).click();
  await page.getByRole('heading',{name:t('已完成',[],locale),exact:true}).waitFor();
  assert.equal(await page.locator('.task-row').count(),3);
  await shot(`completed.${locale}`);
  await page.locator('.side-settings').click();
  await page.locator('.settings-heading h2').getByText(t('常规',[],locale),{exact:true}).waitFor();
  await shot(`settings.${locale}`);
 }
 assert.deepEqual(await page.evaluate(()=>window.__documentationActions),[]);
 assert.deepEqual(errors,[]);
 await fs.mkdir(path.join(root,'test-results'),{recursive:true});
 await fs.writeFile(path.join(root,'test-results/project-docs-capture.json'),JSON.stringify({
  passed:true,syntheticData:true,personalProfileUsed:false,taskMutations:0,viewport:{width:1180,height:780},screenshots,errors
 },null,2)+'\n');
 console.log(`Captured ${screenshots.length} current-interface examples; no task mutations or page errors.`);
}finally{
 await browser?.close();
 await server.close();
}
