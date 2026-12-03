import {createRequire} from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
fs.mkdirSync('test-results',{recursive:true});
const preview=process.env.UI_PREVIEW_URL?null:await createServer({server:{host:'127.0.0.1',port:5173,strictPort:true}});
if(preview)await preview.listen();
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
const page=await browser.newPage({viewport:{width:1180,height:780},deviceScaleFactor:1});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.addInitScript(()=>{
 const settings={saveDir:'C:/Users/Preview/Videos',cacheDir:'C:/Users/Preview/Cache',concurrentTasks:2,threads:0,globalConnections:0,networkMode:'direct',collision:'rename',retries:5,timeout:30,speedLimit:0,quality:'best',output:'mp4',transcode:false,cleanup:true,autoStart:true,autoResume:false,notifications:true,theme:'light',pageSize:10,proxy:'',userAgent:'Mozilla/5.0',allowLocalNetwork:false};
 const names=['夏日旅行的第一段记忆.mp4','lecture-2026-full-recording.mp4','episode_03_high_quality.mp4','城市夜景与远山.mp4','documentary-complete-season.mp4'];
 const tasks=Array.from({length:15},(_,i)=>({id:String(i),url:'https://cdn.example.com/'+i+'.m3u8',title:names[i%names.length]+(i>=5?i:''),status:['downloading','paused','failed','queued','completed'][i%5],kind:'hls',createdAt:Date.now()-i*60000,progress:43+i,downloaded:(28+i*23)*1048576,total:720*1048576,speed:i%5===0?8.6*1048576:0,duration:400,outputPath:'C:/Users/Preview/Videos/'+names[i%names.length],error:i%5===2?'服务器拒绝访问（403）。请检查授权信息。':'',logs:[],saveDir:settings.saveDir,sourceHost:'cdn.example.com'}));
 tasks[4].title='Setup.exe';tasks[4].outputPath='C:/Users/Preview/Videos/Setup.exe';tasks[4].kind='file';tasks[4].output='exe';tasks[4].contentType='application/x-msdownload';
 for(let i=0;i<10;i++)tasks.push({...tasks[9],id:`completed-${i}`,title:`已完成测试 ${i+1}.mp4`,outputPath:`C:/Users/Preview/Videos/已完成测试 ${i+1}.mp4`,fileState:i===0?'missing':'available'});
 tasks.push({...tasks[9],id:'renamed-download',title:'index',status:'paused',outputPath:'C:/Users/Preview/Videos/index (1).mp4'});
 tasks.push({...tasks[9],id:'renamed-completed',title:'index',status:'completed',outputPath:'C:/Users/Preview/Videos/index (2).mp4'});
 tasks.push({...tasks[9],id:'audio',title:'声轨.mp3',kind:'file',output:'mp3',outputPath:'C:/Users/Preview/Videos/声轨.mp3'});
 tasks.push({...tasks[9],id:'archive',title:'资料.zip',kind:'file',output:'zip',outputPath:'C:/Users/Preview/Videos/资料.zip'});
 const snapshot={tasks,settings,language:{preference:'zh-Hans',resolved:'zh-Hans',preferredLanguages:['zh-CN']},sourcePages:[],components:{complete:true,total:10,missing:0,repairing:false},desktop:true,version:'0.1.2'};
 window.__nuvylenSnapshot=snapshot;
 window.desktop={
  snapshot:async()=>({ok:true,value:structuredClone(window.__nuvylenSnapshot)}),onChange:callback=>{window.__nuvylenChanged=callback;return()=>{};},onComponentProgress:()=>()=>{},importComponentPack:async()=>window.desktop.repairProgram(),
  saveSettings:async value=>{snapshot.settings=value;return {ok:true,value};},
  taskDetails:async id=>({ok:true,value:{...snapshot.tasks.find(t=>t.id===id),fileAvailable:true}}),
  toolsStatus:async()=>({ok:true,value:[{name:'re',available:true},{name:'ffmpeg',available:true},{name:'ffprobe',available:true}]}),
  programStatus:async()=>({ok:true,value:{complete:true,total:10,missing:0}}),
  checkUpdates:async()=>({ok:true,value:{state:'unconfigured',message:'当前为本地测试版。正式发布到 GitHub 后，此处可检查更新。'}}),
  repairProgram:async()=>{window.__nuvylenSnapshot.components={complete:true,total:10,missing:0,repairing:false};return{ok:true,value:window.__nuvylenSnapshot.components};},
  taskAction:async()=>({ok:true,value:true}),
 };
});
try{
 await page.goto(process.env.UI_PREVIEW_URL||'http://127.0.0.1:5173');await page.getByRole('heading',{name:'下载',exact:true}).waitFor();
 assert.equal(await page.locator('.sidebar').count(),0);
 assert.equal(await page.locator('.app-topbar').count(),0);
 assert.equal(await page.locator('.app-sidebar').count(),1);
 assert.equal(await page.locator('.sidebar-rail nav').evaluate(el=>getComputedStyle(el).flexDirection),'column');
 const sidebarBounds=await page.locator('.app-sidebar').boundingBox();
 const workspaceBounds=await page.locator('main.workspace').boundingBox();
 assert.ok(sidebarBounds.x+sidebarBounds.width<=workspaceBounds.x);
 assert.equal(await page.locator('.column-head').count(),0);
 assert.equal(await page.locator('.command-dock').count(),1);
 assert.equal(await page.locator('main.workspace .command-dock').count(),1);
 assert.equal(await page.getByRole('button',{name:'新建下载',exact:true}).count(),1);
 assert.equal(await page.getByText('时长待解析').count(),0);
 assert.equal(await page.getByText('cdn.example.com',{exact:true}).count(),0);
 assert.equal(await page.getByRole('group',{name:'任务状态筛选'}).getByRole('button',{pressed:true}).count(),1);
 await page.waitForTimeout(200);
 await checkRowAlignment('downloads');
 await page.getByRole('textbox',{name:'搜索文件',exact:true}).fill('index (1)');
 assert.equal(await page.locator('.filename').textContent(),'index (1)');
 await page.getByRole('button',{name:'查看 index (1).mp4 详情',exact:true}).click();
 await page.getByRole('heading',{name:'index (1).mp4',exact:true}).waitFor();
 await page.getByRole('button',{name:'清除搜索',exact:true}).click();
 const taskList=page.locator('.task-list');
 assert.equal(await taskList.evaluate(el=>getComputedStyle(el).overflowY),'auto');
 assert.ok(await taskList.evaluate(el=>el.scrollHeight>el.clientHeight));
 const panelBounds=await page.locator('.task-panel').boundingBox();const listBounds=await taskList.boundingBox();const dockBounds=await page.locator('.command-dock').boundingBox();
 assert.ok(listBounds.y+listBounds.height<=panelBounds.y+panelBounds.height+1);
 assert.ok(panelBounds.y+panelBounds.height<=dockBounds.y);
 const dockBeforeScroll=await page.locator('.command-dock').boundingBox();
 await taskList.evaluate(el=>el.scrollTop=el.scrollHeight);assert.ok(await taskList.evaluate(el=>el.scrollTop>0));
 const dockAfterScroll=await page.locator('.command-dock').boundingBox();
 assert.ok(Math.abs(dockBeforeScroll.y-dockAfterScroll.y)<1);
 const lastTask=await page.locator('.task-item').last().boundingBox();
 assert.ok(lastTask.y+lastTask.height<=dockAfterScroll.y);
 await capture({path:'test-results/workspace-downloads-scrolled.png'});
 await taskList.evaluate(el=>el.scrollTop=0);
 await capture({path:'test-results/workspace-downloads.png'});
 await page.getByLabel('全选本页',{exact:true}).check();
 await page.getByLabel('已选 10 项',{exact:true}).waitFor();
 assert.equal(await page.locator('.command-dock').getByRole('button',{name:'暂停所选任务',exact:true}).count(),1);
 assert.equal(await page.locator('.selection-bar').getByRole('button',{name:'暂停所选任务',exact:true}).count(),0);
 const dock=await page.locator('.command-dock').boundingBox();assert.ok(dock.y+dock.height<=780);
 await capture({path:'test-results/workspace-selection.png'});
 await page.getByRole('button',{name:'反选本页',exact:true}).click();
 assert.equal(await page.getByLabel('已选 10 项',{exact:true}).count(),0);
 await page.getByRole('button',{name:'查看原因',exact:true}).first().click();
 await page.getByRole('heading',{name:'服务器拒绝访问',exact:true}).waitFor();
 await page.waitForTimeout(200);
 await capture({path:'test-results/workspace-error.png'});
 await page.getByRole('button',{name:'关闭',exact:true}).click();
 await page.evaluate(()=>{const task=window.__nuvylenSnapshot.tasks.find(t=>t.id==='2');task.kind='file';window.__nuvylenChanged();});
 await page.getByRole('button',{name:'查看原因',exact:true}).first().click();
 await page.getByRole('heading',{name:'下载授权不可用',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'补充来源页',exact:true}).count(),0);
 await page.getByRole('button',{name:'关闭',exact:true}).click();
 await page.evaluate(()=>{const task=window.__nuvylenSnapshot.tasks.find(t=>t.id==='2');task.error='下载链接的临时授权已过期（403）。已有缓存已保留，请从原下载网页重新获取地址，再使用「替换链接并继续」。';window.__nuvylenChanged();});
 await page.getByRole('button',{name:'查看原因',exact:true}).first().click();
 await page.getByRole('heading',{name:'下载链接已过期',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'补充来源页',exact:true}).count(),0);
 await page.getByRole('button',{name:'替换链接',exact:true}).click();
 await page.getByRole('textbox',{name:'新的资源链接',exact:true}).fill('https://example.com/refreshed.zip');
 assert.equal(await page.getByRole('button',{name:'保存并重试',exact:true}).isEnabled(),true);
 await capture({path:'test-results/signed-link-expired.png'});
 await page.getByRole('button',{name:'关闭',exact:true}).click();
 await page.evaluate(()=>{const task=window.__nuvylenSnapshot.tasks.find(t=>t.id==='2');task.kind='hls';task.error='服务器拒绝访问（403）。请检查授权信息。';window.__nuvylenChanged();});
 await page.getByRole('button',{name:/查看 夏日旅行.*详情/}).first().click();
 await page.getByRole('heading',{name:'夏日旅行的第一段记忆.mp4',exact:true}).waitFor();
 await page.waitForTimeout(200);
 assert.equal(await page.getByRole('dialog').count(),0);
 assert.equal(await page.locator('.inline-task-details').count(),1);
 await capture({path:'test-results/workspace-details.png'});
 await page.getByRole('button',{name:/查看 夏日旅行.*详情/}).first().click();
 assert.equal(await page.locator('.inline-task-details').count(),0);
 await page.getByRole('button',{name:'新建下载',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'新建下载'});
 assert.equal(await dialog.getByLabel('任务画质').count(),0);
 await dialog.getByRole('button',{name:'开始下载',exact:true}).click();
 await page.getByRole('alert').filter({hasText:'请粘贴资源链接'}).waitFor();
 await dialog.getByRole('textbox',{name:'资源链接',exact:true}).fill('https://example.com/index.m3u8');
 const filename=dialog.getByRole('textbox',{name:'文件名',exact:true});
 await filename.pressSequentially('课程_01.mp4');
 assert.equal(await filename.inputValue(),'课程_01.mp4','typing preserves the filename');
 assert.equal(await filename.evaluate(el=>el===document.activeElement),true,'typing keeps focus in the field');
 const pickerHeight=await dialog.locator('.path-input>.button').evaluate(el=>el.getBoundingClientRect().height);
 assert.equal(await dialog.getByRole('textbox',{name:'任务保存文件夹'}).evaluate(el=>el.getBoundingClientRect().height),pickerHeight,'folder field and picker have equal heights');
 const start=dialog.getByRole('button',{name:'开始下载',exact:true});
 await start.focus();await page.keyboard.press('Tab');
 assert.equal(await dialog.getByRole('button',{name:'关闭',exact:true}).evaluate(el=>el===document.activeElement),true,'Tab stays inside the dialog');
 await filename.focus();
 await page.waitForTimeout(200);
 await capture({path:'test-results/workspace-new-download.png'});
 await dialog.getByRole('button',{name:'高级选项',exact:true}).click();
 await dialog.getByLabel('视频所在网站').fill('https://example.com/');
 assert.equal(await dialog.getByLabel('下载成功后记住此网站').isChecked(),true);
 await page.waitForTimeout(200);
 await capture({path:'test-results/workspace-new-advanced.png'});
 await page.keyboard.press('Escape');
 await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'已完成',exact:true}).click();
 await page.waitForTimeout(200);
 await checkScrollBoundary('completed');
 await checkRowAlignment('completed');
 assert.equal(await page.getByText('文件已删除或找不到',{exact:true}).count(),1);
 assert.equal(await page.getByRole('button',{name:'播放 已完成测试 1.mp4',exact:true}).isDisabled(),true);
 assert.equal(await page.getByRole('button',{name:'打开 Setup.exe',exact:true}).count(),1);
 assert.equal(await page.getByRole('button',{name:'播放 Setup.exe',exact:true}).count(),0);
 await capture({path:'test-results/workspace-completed-compact-actions.png'});
 await page.getByRole('textbox',{name:'搜索文件',exact:true}).fill('index (2)');
 assert.equal(await page.locator('.filename').textContent(),'index (2)');
 await page.getByRole('button',{name:'查看 index (2).mp4 详情',exact:true}).click();
 await page.getByRole('heading',{name:'index (2).mp4',exact:true}).waitFor();
 assert.equal(await page.locator('.file-art').getAttribute('data-file-type'),'mp4');
 await page.getByRole('button',{name:'清除搜索',exact:true}).click();
 await page.getByRole('button',{name:'查看 Setup.exe 详情'}).click();
 assert.equal(await page.locator('.detail-shortcuts').getByRole('button',{name:'打开',exact:true}).count(),1);
 assert.equal(await page.locator('.detail-shortcuts').getByRole('button',{name:'播放',exact:true}).count(),0);
 await capture({path:'test-results/workspace-completed.png'});
 await page.getByRole('button',{name:'设置',exact:true}).click();
 await page.getByRole('button',{name:'保存与清理',exact:true}).click();
 await page.waitForTimeout(200);
 const settingsDirection=await page.locator('.settings-nav').evaluate(el=>getComputedStyle(el).flexDirection);assert.equal(settingsDirection,'row');
 await capture({path:'test-results/workspace-settings.png'});
 await page.getByRole('button',{name:'常规',exact:true}).click();
 await checkNeutralControls('light');
 await page.getByLabel('界面主题').click();
 await capture({path:'test-results/workspace-settings-picker.png'});
 await page.keyboard.press('Escape');
 await page.getByRole('switch',{name:'下载完成通知',exact:true}).click();
 assert.equal(await page.getByRole('switch',{name:'下载完成通知',exact:true}).getAttribute('aria-checked'),'false');
 await page.getByRole('status').filter({hasText:'已保存'}).waitFor();
 await page.getByLabel('界面主题').selectOption('dark');
 await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
 await page.waitForTimeout(200);
 await checkNeutralControls('dark');
 await capture({path:'test-results/workspace-dark.png'});
 await page.getByLabel('界面主题').selectOption('light');
 await page.setViewportSize({width:900,height:620});
 await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:/^下载/}).click();
 await page.waitForTimeout(200);
 await checkScrollBoundary('compact');
 await checkRowAlignment('compact');
 await capture({path:'test-results/workspace-compact.png'});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.getByRole('button',{name:'新建下载',exact:true}).click();
 const compact=await page.getByRole('dialog',{name:'新建下载'}).boundingBox();
 assert.ok(compact.height<=577,`compact dialog stays within 576px, allowing subpixel rounding (${compact.height})`);
 await page.keyboard.press('Escape');
 await page.setViewportSize({width:640,height:620});
 await checkScrollBoundary('narrow');
 await checkRowAlignment('narrow');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await capture({path:'test-results/workspace-narrow.png'});
 await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'已完成',exact:true}).click();
 await checkRowAlignment('completed-narrow');
 await checkScrollBoundary('completed-narrow');
 await capture({path:'test-results/workspace-completed-narrow.png'});
 await page.emulateMedia({reducedMotion:'reduce'});
 assert.equal(await page.locator('.progress-track span').first().count(),0);
 await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'下载任务',exact:true}).click();
 assert.equal(await page.locator('.progress-track span').first().evaluate(el=>getComputedStyle(el).transitionDuration),'0s','reduced motion disables progress transitions');
 const progress=await page.getByRole('progressbar').first().evaluate(el=>({value:Number(el.getAttribute('aria-valuenow')),fill:el.firstElementChild.getBoundingClientRect().width/ el.getBoundingClientRect().width}));
 assert.ok(Math.abs(progress.fill-progress.value/100)<.001,'rendered progress matches accessible progress');
 const rowButton=page.locator('.row-control:not(:disabled)').first();
 const before=await rowButton.boundingBox(),beforeColor=await rowButton.evaluate(el=>getComputedStyle(el).backgroundColor);
 await rowButton.hover();
 assert.notEqual(await rowButton.evaluate(el=>getComputedStyle(el).backgroundColor),beforeColor,'hover gives visible feedback');
 assert.deepEqual(await rowButton.boundingBox(),before,'hover keeps the action aligned');
 await page.keyboard.press('Tab');
 await rowButton.focus();
 assert.equal(await rowButton.evaluate(el=>getComputedStyle(el).outlineStyle),'solid','keyboard focus is visible');
 assert.equal(await page.locator('.task-row').evaluateAll(rows=>rows.some(row=>row.scrollWidth>row.clientWidth)),false,'row contents fit the narrow window');
 assert.deepEqual(errors,[]);
 await page.evaluate(()=>{window.__nuvylenSnapshot.components={complete:false,total:10,missing:10,repairing:false};window.__nuvylenChanged();});
 await page.getByRole('heading',{name:'完成首次运行准备',exact:true}).waitFor();
 await capture({path:'test-results/component-setup.png'});
 await page.getByRole('button',{name:'选择组件文件夹',exact:true}).click();
 await page.getByRole('heading',{name:'下载',exact:true}).waitFor();
 console.log('First-run component gate passed: incomplete components block the workspace until verified installation completes.');
 console.log('Workspace UI passed: left navigation, inline details, anchored batch actions, error help, compact form, settings tabs, themes and narrow window.');
}finally{await browser.close();await preview?.close();}

async function capture(options){if(process.env.UI_CAPTURE!=='0')await page.screenshot(options);}

async function checkNeutralControls(theme){
 const selected=page.locator('.settings-nav button.selected');
 const toggle=page.getByRole('switch',{name:'添加后立即下载',exact:true});
 const select=page.getByLabel('界面主题');
 await page.keyboard.press('Tab');
 await select.focus();
 await page.waitForTimeout(180);
 for(const [name,locator,property] of [['settings selection',selected,'color'],['enabled switch',toggle,'backgroundColor'],['focused select',select,'borderTopColor']]){
  const color=await locator.evaluate((el,key)=>getComputedStyle(el)[key],property);
  const values=color.match(/[\d.]+/g).slice(0,3).map(Number);
  assert.ok(Math.max(...values)-Math.min(...values)<=12,`${theme} ${name} is neutral: ${color}`);
 }
 assert.equal(await select.evaluate(el=>getComputedStyle(el).outlineStyle),'solid',`${theme}: keyboard focus remains visible`);
}

async function checkRowAlignment(label){
 const rows=await page.locator('.task-row').evaluateAll(elements=>elements.map(row=>{
  const bounds=selector=>{const rect=row.querySelector(selector).getBoundingClientRect();return {x:rect.x,right:rect.right,center:rect.y+rect.height/2,height:rect.height};};
  return {state:bounds('.task-state'),action:bounds('.row-control'),menu:bounds('.row-actions>.icon-button'),rowRight:row.getBoundingClientRect().right};
 }));
 for(const row of rows){
  assert.ok(Math.abs(row.state.center-row.action.center)<1,`${label}: status and action share a centerline`);
  assert.ok(Math.abs(row.menu.center-row.action.center)<1,`${label}: menu and action share a centerline`);
  assert.ok(Math.abs(row.state.height-row.action.height)<1&&Math.abs(row.menu.height-row.action.height)<1,`${label}: status and controls have matching heights`);
  assert.ok(row.state.right<=row.action.x&&row.action.right<=row.menu.x,`${label}: controls do not overlap`);
  assert.ok(row.menu.right<=row.rowRight,`${label}: controls stay inside the row`);
  assert.ok(Math.abs(row.action.x-rows[0].action.x)<1,`${label}: action columns align across rows`);
 }
}

async function checkScrollBoundary(label){
 const list=page.locator('.task-list'),dock=page.locator('.command-dock');
 await list.evaluate(el=>el.scrollTop=el.scrollHeight);
 const bounds=await list.boundingBox(),footer=await dock.boundingBox(),last=await page.locator('.task-item').last().boundingBox();
 assert.ok(bounds.y+bounds.height<=footer.y,`${label}: list stays above the dock`);
 assert.ok(last.y+last.height<=bounds.y+bounds.height+1,`${label}: final row is fully visible`);
 assert.ok(footer.y+footer.height<=(await page.viewportSize()).height,`${label}: dock stays in the window`);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollHeight>innerHeight),false,`${label}: only the list scrolls`);
 await capture({path:`test-results/workspace-${label}-scrolled.png`});
 await list.evaluate(el=>el.scrollTop=0);
}
