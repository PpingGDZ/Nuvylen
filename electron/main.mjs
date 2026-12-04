import { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, Notification, Menu, clipboard, session, Tray } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Store, defaults, ACTIVE, httpUrl, safeName, cleanTaskCache, cleanupCompletedTaskCaches, redact, ownedWorkDir } from './core.mjs';
import { DownloadEngine } from './engine.mjs';
import { inspectSource } from './network.mjs';
import { CacheProgress } from './cache-progress.mjs';
import { matchSourcePage, sourceScope, normalizeSourceUrl, sourceRuleFromInput } from './source-pages.mjs';
import { isPlayableMedia } from '../shared/file-types.mjs';
import { taskFileName } from '../shared/task-presentation.mjs';
import { CompletedFiles } from './completed-files.mjs';
import { taskMenuEntries, popupTaskMenu } from './task-menu.mjs';
import {consentState,acceptTerms} from '../shared/usage-terms.mjs';
import {installTray} from './tray-lifecycle.mjs';
import {saveFeedback} from './feedback.mjs';
import {Components} from './components.mjs';
import {resolveUserDataDirectory} from './identity.mjs';
import {UpdateService} from './releases.mjs';
import {languageState,saveLanguage} from './language.mjs';
import {setLocale,t} from '../shared/i18n.mjs';
import {editMenuEntries} from './edit-menu.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
app.setName('Nuvylen');
function configureUserData(){
  const override=process.env.NUVYLEN_DATA_DIR||process.env.LIUGUANG_DATA_DIR;
  if(override)app.setPath('userData',override);
  else app.setPath('userData',resolveUserDataDirectory(app.getPath('appData'),{onConflict:({reason})=>{
    if(reason==='two-profiles')throw new Error('发现新旧两份用户记录，已保留全部数据，请先联系开发者检查。');
  }}));
}
let window,store,engine,trayControl,components,updates,componentStatus={complete:false,total:0,missing:0,repairing:false},quitting=false,shutdownReady=false;
const backgroundWork=new Set();
function background(promise){backgroundWork.add(promise);void promise.finally(()=>backgroundWork.delete(promise)).catch(()=>{});return promise;}
const completedFiles=new CompletedFiles();
const toolsDir=app.isPackaged?path.join(process.resourcesPath,'engines'):path.resolve(here,'../resources/engines');
const tools={re:path.join(toolsDir,'N_m3u8DL-RE.exe'),ffmpeg:path.join(toolsDir,'ffmpeg.exe'),ffprobe:path.join(toolsDir,'ffprobe.exe')};
const preferredLanguages=()=>app.getPreferredSystemLanguages();
const snapshot=()=>({tasks:store.tasks.map(({secret,logs,rememberSourcePage,...task})=>({...task,fileState:completedFiles.state(task),logs:[]})),settings:store.settings,language:languageState(store,preferredLanguages()),sourcePages:store.sourcePages,consent:consentState(store),components:componentStatus,updates:updates?.status(),trayAvailable:trayControl?.available()??false,desktop:true,version:app.getVersion()});
function taskHeaders(url,input){
  const headers=headersFrom(input.headers);
  if(!headers.Referer&&input.useSavedReferer!==false){
    const rule=matchSourcePage(store.sourcePages,url);
    if(rule)headers.Referer=rule.referer;
  }
  return headers;
}
function headersFrom(input){const result={};for(const [key,value]of Object.entries(input||{})){if(!['Referer','Cookie','Authorization'].includes(key)||typeof value!=='string'||/[\r\n]/.test(value)||value.length>16000)throw new Error('请求头无效');if(value)result[key]=key==='Referer'?normalizeSourceUrl(value):value;}return result;}
function encode(headers){if(!Object.keys(headers).length)return '';if(!safeStorage.isEncryptionAvailable())throw new Error('系统凭据加密不可用，未保存敏感请求头。');return safeStorage.encryptString(JSON.stringify(headers)).toString('base64');}
function decode(secret){return secret?JSON.parse(safeStorage.decryptString(Buffer.from(secret,'base64'))):{};}
const beforeConsent=new Set(['snapshot','saveLanguage','acceptTerms','quitApp','windowAction','openNotices']);
const beforeComponents=new Set([...beforeConsent,'programStatus','repairProgram','importComponentPack']);
function handle(name,fn){ipcMain.handle(`app:${name}`,async(event,...args)=>{if(event.sender!==window?.webContents||event.senderFrame!==window.webContents.mainFrame)throw new Error('不可信请求');try{if(quitting)throw new Error('程序正在退出');if(consentState(store).required&&!beforeConsent.has(name))throw new Error('请先阅读并同意使用声明');if(!componentStatus.complete&&!beforeComponents.has(name))throw new Error('请先完成运行组件安装');if(components?.repairing&&['addTasks','taskAction','replaceTaskLink','updateTaskHeaders'].includes(name))throw new Error('正在安装程序组件，请稍后操作');return{ok:true,value:await fn(...args)};}catch(error){return{ok:false,error:redact(error.message)};}});}
async function boot(){
configureUserData();
if(!app.requestSingleInstanceLock()){app.quit();return;}
app.on('second-instance',()=>{if(window){if(window.isMinimized())window.restore();window.show();window.focus();}});
await app.whenReady();
app.setAppUserModelId('app.nuvylen.downloader');
Menu.setApplicationMenu(null);
const systemSession=session.fromPartition('download-system-proxy',{cache:false});
await systemSession.setProxy({mode:'system'});
store=new Store(app.getPath('userData'),defaults(path.join(app.getPath('downloads'),'Nuvylen')));
setLocale(languageState(store,preferredLanguages()).resolved);
handle('saveLanguage',input=>{
  const state=saveLanguage(store,input,preferredLanguages());
  trayControl?.refresh();
  window.webContents.send('app:changed');
  return state;
});
const releaseConfig=JSON.parse(fs.readFileSync(path.join(here,'release-config.json'),'utf8'));
updates=new UpdateService({store,session:systemSession,repository:releaseConfig.githubRepository,currentVersion:app.getVersion(),ready:()=>!quitting&&!consentState(store).required&&componentStatus.complete&&!components?.repairing,changed:()=>{if(window&&!window.isDestroyed())window.webContents.send('app:changed');}});
handle('checkUpdates',()=>updates.check({manual:true}));
handle('updateAction',input=>updates.action(input));
handle('openUpdatePage',version=>shell.openExternal(updates.page(version)));
const catalog=JSON.parse(fs.readFileSync(path.join(here,'component-catalog.json'),'utf8'));
components=new Components(toolsDir,path.resolve(toolsDir,'../recovery'),path.join(app.getPath('userData'),'components'),catalog,{githubRepository:releaseConfig.componentsRepository??releaseConfig.githubRepository,releaseTag:releaseConfig.componentReleaseTag||`components-${catalog.version.slice(0,12)}`});
componentStatus=await components.status();
function refreshTools(){for(const [name,file]of Object.entries(tools))tools[name]=path.join(components.directory,path.basename(file));}
refreshTools();engine=new DownloadEngine(store,tools,decode,systemSession);engine.suspended=consentState(store).required||!componentStatus.complete;
let startupResumed=false;
function resumeOnStartup(){updates.schedule();if(startupResumed||engine.suspended)return;startupResumed=true;if(store.settings.autoResume){for(const task of store.tasks.filter(t=>t.status==='paused'))engine.update(task,{status:'queued'});engine.schedule();}}
handle('acceptTerms',input=>{if(!consentState(store).required)return consentState(store);const result=acceptTerms(store,input);engine.suspended=!componentStatus.complete;resumeOnStartup();window.webContents.send('app:changed');return result;});
handle('quitApp',()=>{setImmediate(()=>app.quit());return true;});
handle('openNotices',async()=>{const error=await shell.openPath(path.resolve(here,'../THIRD_PARTY_NOTICES.md'));if(error)throw new Error(error);});
handle('programStatus',async()=>{
  componentStatus=await components.status();
  refreshTools();
  if(!componentStatus.complete){
    updates.schedule();
    engine.suspended=true;
    // Once the setup gate opens, task controls are intentionally unavailable.
    // Pause existing transfers first so a missing component cannot strand them.
    await Promise.all([...engine.running.keys()].map(id=>engine.pause(id)));
  }
  if(!window.isDestroyed())window.webContents.send('app:changed');
  return componentStatus;
});
async function repairProgram(recovery){
  if(consentState(store).required)throw new Error('请先阅读并同意使用声明。');
  if(engine.running.size)throw new Error('请先暂停下载任务，再修复程序');
  engine.suspended=true;updates.schedule();
  try{const result=await components.repair(systemSession,progress=>{if(!window.isDestroyed())window.webContents.send('app:component-progress',progress);},{recovery});refreshTools();componentStatus=result;return result;}
  finally{componentStatus=await components.status();engine.suspended=quitting||consentState(store).required||!componentStatus.complete;if(!engine.suspended){resumeOnStartup();engine.schedule();}if(!window.isDestroyed())window.webContents.send('app:changed');}
}
handle('repairProgram',()=>repairProgram());
handle('importComponentPack',async()=>{
  if(components.repairing)throw new Error('组件正在安装，请稍候。');
  const result=await dialog.showOpenDialog(window,{title:t('选择 Nuvylen 组件包解压后的文件夹'),properties:['openDirectory']});
  if(result.canceled)return null;
  return repairProgram(result.filePaths[0]);
});
handle('saveFeedback',input=>saveFeedback(store.dir,input,{version:app.getVersion(),platform:process.platform,arch:process.arch,networkMode:store.settings.networkMode}));
handle('openFeedbackFolder',async()=>{const folder=path.join(store.dir,'feedback');fs.mkdirSync(folder,{recursive:true});const error=await shell.openPath(folder);if(error)throw new Error(error);});
handle('snapshot',snapshot);
handle('checkTaskFiles',async ids=>{
  if(!Array.isArray(ids)||ids.length>100||ids.some(id=>typeof id!=='string'))throw new Error('文件检测参数无效');
  const selected=new Set(ids);
  return completedFiles.check(store.tasks.filter(task=>selected.has(task.id)));
});
handle('taskDetails',async id=>{
  const task=store.tasks.find(t=>t.id===id);if(!task)throw new Error('任务不存在');
  const {secret,rememberSourcePage,...result}=task;
  await completedFiles.check([task]);
  const fileState=completedFiles.state(task);
  return {...result,referer:decode(secret).Referer||'',fileState,fileAvailable:fileState==='available'};
});
handle('replaceTaskLink',async({id,url})=>{
  const task=store.tasks.find(t=>t.id===id);if(!task)throw new Error('任务不存在');
  await engine.replaceLink(task,httpUrl(url));
});
handle('updateTaskHeaders',({id,referer,rememberSourcePage=false})=>{
  const task=store.tasks.find(t=>t.id===id);if(!task)throw new Error('任务不存在');
  if(!['paused','failed'].includes(task.status)||engine.running.has(id))throw new Error('请先暂停任务。');
  const headers=decode(task.secret);
  if(referer?.trim())headers.Referer=normalizeSourceUrl(referer);else delete headers.Referer;
  const remembered=rememberSourcePage&&headers.Referer?sourceRuleFromInput({downloadUrl:task.url,referer:headers.Referer}):null;
  engine.update(task,{secret:encode(headers),error:'',rememberSourcePage:remembered?{origin:remembered.origin,directory:remembered.directory}:undefined});
  engine.queue(task);engine.schedule();
});
handle('renameTask',({id,title})=>{
  const task=store.tasks.find(t=>t.id===id);if(!task)throw new Error('任务不存在');
  if(!['paused','failed'].includes(task.status)||engine.running.has(id))throw new Error('请先暂停任务。');
  engine.update(task,{title:safeName(title),outputPath:'',error:''});
});
handle('taskMenu',({ids})=>{
  if(!Array.isArray(ids)||!ids.length||ids.length>10000||ids.some(id=>typeof id!=='string'))throw new Error('任务选择无效');
  const selected=new Set(ids),tasks=store.tasks.filter(task=>selected.has(task.id));
  const entries=taskMenuEntries(tasks,fs.existsSync,t);
  if(tasks.length===1){const open=entries.find(entry=>entry.action==='open');if(open&&isPlayableMedia(tasks[0]))open.label=t('播放');}
  return popupTaskMenu(Menu,window,entries);
});
handle('saveSettings',async s=>{store.saveSettings(s);updates.schedule();await cleanupCompletedTaskCaches(store,(task,error)=>engine.log(task,`已完成任务的缓存清理重试失败：${error.message}`));engine.schedule();window.webContents.send('app:changed');return store.settings;});
handle('chooseDirectory',async current=>{const r=await dialog.showOpenDialog(window,{defaultPath:typeof current==='string'&&path.isAbsolute(current)?current:app.getPath('downloads'),properties:['openDirectory','createDirectory']});return r.canceled?null:r.filePaths[0];});
handle('importText',async()=>{const r=await dialog.showOpenDialog(window,{filters:[{name:t('链接列表'),extensions:['txt']}],properties:['openFile']});if(r.canceled)return '';const file=r.filePaths[0];if(fs.statSync(file).size>1024*1024)throw new Error('列表文件不能超过 1 MB');return fs.readFileSync(file,'utf8');});
handle('inspect',async input=>{
  const url=httpUrl(input.url);
  const {downloadHeaders,sourceHeaders,...info}=await inspectSource(url,{...store.settings,systemSession},taskHeaders(url,input));
  // Internal transport headers may contain credentials; keep them in the main
  // process rather than returning them to the renderer's preview response.
  return info;
});
handle('forgetSourcePage',({origin,directory})=>{
  const rule=store.sourcePages.find(rule=>rule.origin===origin&&rule.directory===directory);
  if(rule)store.forgetSourcePage(rule);
  window.webContents.send('app:changed');
});
handle('saveSourceRule',({rule,previous})=>{
  store.saveSourceRule(rule,previous);
  window.webContents.send('app:changed');
});
handle('deleteSourceRules',rules=>{store.deleteSourceRules(rules);window.webContents.send('app:changed');});
handle('clearSourceRules',()=>{store.clearSourceRules();window.webContents.send('app:changed');});
handle('addTasks',async input=>{
  if(!Array.isArray(input.items)||input.items.length>500||!input.items.length)throw new Error('每次请添加 1–500 条链接');
  const items=input.items.map(item=>{
    const url=httpUrl(item.url);
    const headers=taskHeaders(url,input);
    let rememberSourcePage;
    if(input.rememberSourcePage&&input.headers?.Referer){
      const rule=sourceRuleFromInput({downloadUrl:url,referer:headers.Referer,mode:input.rememberSourcePage});
      rememberSourcePage={origin:rule.origin,directory:rule.directory};
    }
    return {url,title:safeName(item.title||decodeURIComponent(new URL(url).pathname.split('/').pop()||'下载文件')),userNamed:Boolean(item.title),quality:['best','1080','720','480'].includes(input.quality)?input.quality:store.settings.quality,saveDir:input.saveDir||store.settings.saveDir,secret:encode(headers),rememberSourcePage};
  });
  if(!path.isAbsolute(items[0].saveDir))throw new Error('请选择完整保存路径');
  const added=[];for(const item of items){if(store.tasks.some(t=>t.url===item.url&&t.status!=='completed'))continue;const task=store.add(item);if(!input.startNow)engine.update(task,{status:'paused'});added.push(task.id);}
  engine.schedule();window.webContents.send('app:changed');return added;
});
handle('taskAction',async({ids,action})=>{
  if(!Array.isArray(ids)||ids.length>10000)throw new Error('任务选择无效');
  const tasks=ids.map(id=>store.tasks.find(t=>t.id===id)).filter(Boolean);
  if(action==='copyLinks'){clipboard.writeText([...new Set(tasks.map(task=>task.url))].join('\n'));return true;}
  for(const task of tasks){
    if(action==='pause')await engine.pause(task.id);
    else if(action==='resume'||action==='resumeDirect')engine.queue(task,action==='resumeDirect');
    else if(action==='remove'||action==='delete'){
      if(action==='delete'&&task.status!=='completed')throw new Error('仅可删除已完成的文件。');
      await engine.pause(task.id);
      if(action==='delete'&&task.outputPath&&fs.existsSync(task.outputPath))await fs.promises.unlink(task.outputPath);
      await cleanTaskCache(task);store.remove(task.id);
    }else if(action==='open'){if(task.status!=='completed'||!task.outputPath||!fs.existsSync(task.outputPath))throw new Error('文件不存在或尚未完成');const error=await shell.openPath(task.outputPath);if(error)throw new Error(error);}
    else if(action==='reveal'){if(task.outputPath&&fs.existsSync(task.outputPath))shell.showItemInFolder(task.outputPath);else{fs.mkdirSync(task.saveDir,{recursive:true});await shell.openPath(task.saveDir);}}
    else if(action==='copyLink')clipboard.writeText(task.url);
    else if(action==='copyName')clipboard.writeText(taskFileName(task));
    else if(action==='copyPath')clipboard.writeText(task.outputPath||task.saveDir);
    else throw new Error('不支持的任务操作');
  }
  engine.schedule();window.webContents.send('app:changed');return true;
});
handle('openFolder',async()=>{fs.mkdirSync(store.settings.saveDir,{recursive:true});return shell.openPath(store.settings.saveDir);});
handle('windowAction',action=>{if(action==='minimize')window.minimize();if(action==='maximize')window.isMaximized()?window.unmaximize():window.maximize();if(action==='close')window.close();});
window=new BrowserWindow({width:1180,height:780,minWidth:900,minHeight:620,title:'Nuvylen',icon:path.join(here,process.platform==='win32'?'app-icon.ico':'app-icon.png'),backgroundColor:'#f7f8fa',autoHideMenuBar:true,show:false,webPreferences:{preload:path.join(here,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
window.removeMenu();
trayControl=installTray({app,window,Tray,Menu,translate:t,icon:path.join(here,'app-icon.ico'),getCloseBehavior:()=>store.settings.closeBehavior,hasConsent:()=>!consentState(store).required,isQuitting:()=>quitting});
// Refuse further close events until both downloads and repair writes have finished.
window.on('close',event=>{if(quitting&&!shutdownReady)event.preventDefault();});
window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
window.webContents.on('context-menu',(_event,params)=>{if(params.isEditable)Menu.buildFromTemplate(editMenuEntries()).popup({window});});
window.on('focus',()=>{const state=languageState(store,preferredLanguages());setLocale(state.resolved);trayControl?.refresh();window.webContents.send('app:changed');});
window.webContents.on('will-navigate',(event)=>event.preventDefault());
window.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
const dev=process.env.NUVYLEN_DEV_URL||process.env.LIUGUANG_DEV_URL;
if(dev&&new URL(dev).origin==='http://127.0.0.1:5173')await window.loadURL(dev);else await window.loadFile(path.resolve(here,'../dist/index.html'));
window.show();
setImmediate(()=>{if(quitting)return;void background(cleanupCompletedTaskCaches(store,(task,error)=>engine.log(task,`已完成任务的缓存清理重试失败：${error.message}`)).then(()=>{if(!window.isDestroyed())window.webContents.send('app:changed');}));});
engine.on('change',()=>{if(!window.isDestroyed())window.webContents.send('app:changed');});
engine.on('completed',task=>{
  if(task.rememberSourcePage){
    try{
      const {origin,directory}=task.rememberSourcePage;
      const current=sourceScope(task.url);
      if(current?.origin===origin&&current.directory.startsWith(directory)){
        const referer=new URL(httpUrl(decode(task.secret).Referer));
        if(!store.rememberSourcePage({origin,directory},referer.href)){
          engine.log(task,'此范围已有其他来源页，已保留原规则。本次下载不受影响。');
        }
      }
      delete task.rememberSourcePage;
      store.saveTask(task);
    }catch(error){
      engine.log(task,`来源页保存失败：${error.message}`);
    }
  }
  if(store.settings.notifications&&Notification.isSupported())new Notification({title:t('下载完成'),body:t('{0} 已保存',[taskFileName(task)])}).show();
});
if(!engine.suspended)resumeOnStartup();
// Recover old versions' missing byte counters without contacting video hosts.
void background((async()=>{for(const task of store.tasks){if(quitting)break;if(task.status!=='paused'||task.totalSegments)continue;try{const parts=path.join(ownedWorkDir(task.cacheRoot,task.id),'parts');if(!fs.existsSync(parts))continue;const monitor=await new CacheProgress(parts,patch=>{if(task.status==='paused'&&!quitting)engine.update(task,{...patch,speed:0});},{watch:false}).start();await monitor.close();}catch{}}})());
app.on('before-quit',event=>{
  if(shutdownReady)return;event.preventDefault();if(quitting)return;quitting=true;engine.suspended=true;components.cancel();
  void Promise.allSettled([updates.close(),engine.shutdown(),components.repairing,...backgroundWork]).then(()=>{store.close();trayControl?.destroy();shutdownReady=true;app.quit();});
});
app.on('window-all-closed',()=>app.quit());
}
boot().catch(error=>{console.error(error);dialog.showErrorBox(t('Nuvylen 启动失败'),redact(error.message));app.quit();});
