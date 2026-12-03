import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {languages,t} from '../shared/i18n.mjs';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=await fs.mkdtemp(path.resolve('.runtime/i18n-desktop-'));
const report={status:'running',packaged:Boolean(process.env.NUVYLEN_TEST_EXE),root,checks:[]};
const errors=[];
let app;
async function launch(){
 app=await _electron.launch({executablePath:process.env.NUVYLEN_TEST_EXE||require('electron'),args:process.env.NUVYLEN_TEST_EXE?[]:['.'],env:{...process.env,NUVYLEN_DATA_DIR:root,NUVYLEN_DEV_URL:''},timeout:45000});
 const page=await app.firstWindow();
 page.on('pageerror',error=>errors.push(error.message));
 await page.waitForLoadState('domcontentloaded');
 return page;
}
async function quit(page){
 const exited=new Promise(resolve=>app.process().once('exit',resolve));
 await page.evaluate(()=>window.desktop.quitApp());await exited;app=null;
}
try{
 let page=await launch();
 const snapshot=()=>page.evaluate(async()=>(await window.desktop.snapshot()).value);
 await page.locator('select[aria-label="Language"]').waitFor();
 let state=await snapshot();
 assert.equal(state.consent.required,true);
 assert.deepEqual(state.language.preferredLanguages,await app.evaluate(({app})=>app.getPreferredSystemLanguages()));
 const before=structuredClone({settings:state.settings,tasks:state.tasks,consent:state.consent});
 await app.evaluate(({Menu})=>{
  const original=Menu.buildFromTemplate.bind(Menu);
  globalThis.__languageMenus=[];
  Menu.buildFromTemplate=template=>{globalThis.__languageMenus.push(template.map(item=>({role:item.role,label:item.label,type:item.type})));return original(template);};
  Menu.prototype.popup=function(options){options?.callback?.();};
 });
 for(const {id}of languages){
  await page.getByRole('combobox',{name:'Language',exact:true}).selectOption(id);
  await page.waitForFunction(id=>document.documentElement.lang===id,id);
  await page.getByRole('heading',{name:t('开始之前，请阅读使用声明',[],id),exact:true}).waitFor();
  state=await snapshot();assert.equal(state.language.preference,id);
  assert.deepEqual({settings:state.settings,tasks:state.tasks,consent:state.consent},before);
  const menus=await app.evaluate(()=>globalThis.__languageMenus);
  assert.ok(menus.some(menu=>menu.some(item=>item.label===t('退出 Nuvylen',[],id))),`${id}: native tray menu`);
 }
 report.checks.push('all nine languages save before consent; native tray updates immediately; settings, history and consent stay intact');
 await quit(page);
 page=await launch();await page.getByRole('heading',{name:t('开始之前，请阅读使用声明',[],'de'),exact:true}).waitFor();
 assert.equal((await snapshot()).language.preference,'de');
 report.checks.push('manual language survives a full desktop restart');
 await page.getByRole('combobox',{name:'Language',exact:true}).selectOption('en');
 await page.getByRole('region',{name:t('使用声明全文',[],'en')}).evaluate(el=>el.scrollTop=el.scrollHeight);
 await page.getByRole('checkbox',{name:t('我已阅读并同意使用声明',[],'en'),exact:true}).check();
 await page.getByRole('button',{name:t('同意并开始使用',[],'en'),exact:true}).click();
 if(!(await snapshot()).components.complete){
  await page.getByRole('heading',{name:t('完成首次运行准备',[],'en'),exact:true}).waitFor();
  await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});},path.resolve('.runtime/release-components'));
  const s=await snapshot();
  await page.getByRole('button',{name:t(s.components.downloadConfigured?'从本地安装':'选择组件文件夹',[],'en'),exact:true}).click();
 }
 await page.getByRole('heading',{name:t('下载',[],'en'),exact:true}).waitFor({timeout:90000});
 await app.evaluate(({Menu})=>{
  const original=Menu.buildFromTemplate.bind(Menu);globalThis.__editMenus=[];
  Menu.buildFromTemplate=template=>{globalThis.__editMenus.push(template.map(item=>({role:item.role,label:item.label})));return original(template);};
  Menu.prototype.popup=function(options){options?.callback?.();};
 });
 await page.getByRole('button',{name:t('新建下载',[],'en'),exact:true}).click();
 const input=page.locator('textarea').first();
 const entered='https://example.invalid/file.mp4?token={1}';
 await input.fill(entered);
 for(const {id}of languages){
  const result=await page.evaluate(id=>window.desktop.saveLanguage(id),id);assert.equal(result.ok,true);
  await page.waitForFunction(id=>document.documentElement.lang===id,id);
  await input.click({button:'right'});
  await page.waitForTimeout(80);
  const menu=await app.evaluate(()=>globalThis.__editMenus.findLast(menu=>menu.some(item=>item.role==='paste')));
  assert.equal(menu.find(item=>item.role==='paste').label,t('粘贴',[],id));
  assert.equal(menu.find(item=>item.role==='copy').label,t('复制',[],id));
  assert.deepEqual(menu.filter(item=>item.role).map(item=>item.role),['undo','redo','cut','copy','paste','selectAll']);
  assert.equal(await input.inputValue(),entered);
 }
 report.checks.push('real editable-field context menu translates in nine languages and retains native copy/paste roles and input');
 await page.getByRole('button',{name:t('关闭',[],'de'),exact:true}).click();
 assert.equal((await snapshot()).consent.required,false);
 assert.equal((await snapshot()).tasks.length,0);
 const system=await page.evaluate(()=>window.desktop.saveLanguage('system'));assert.equal(system.ok,true);
 await page.waitForFunction(locale=>document.documentElement.lang===locale,system.value.resolved);
 assert.equal((await snapshot()).language.preference,'system');
 report.checks.push('follow-system restores OS preference without re-accepting consent or changing downloads');
 assert.deepEqual(errors,[]);
 await quit(page);
 report.status='passed';console.log(JSON.stringify(report,null,2));
}catch(error){report.status='failed';report.error=error.stack;throw error;}
finally{
 if(app)await app.close();
 if(report.status==='passed'&&path.dirname(root)===path.resolve('.runtime')&&path.basename(root).startsWith('i18n-desktop-')){
  await fs.rm(root,{recursive:true,force:true,maxRetries:5});
 }
 await fs.mkdir('test-results',{recursive:true});await fs.writeFile('test-results/i18n-desktop.json',JSON.stringify(report,null,2));
}
