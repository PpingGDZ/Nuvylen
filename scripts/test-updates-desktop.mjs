import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=await fs.mkdtemp(path.resolve('.runtime/updates-desktop-'));
const report={passed:false,packaged:Boolean(process.env.NUVYLEN_TEST_EXE),executable:process.env.NUVYLEN_TEST_EXE||null,checks:[]},errors=[];
let application,page;
async function launch(){
 application=await _electron.launch({executablePath:process.env.NUVYLEN_TEST_EXE||require('electron'),args:process.env.NUVYLEN_TEST_EXE?[]:['.'],env:{...process.env,NUVYLEN_DATA_DIR:root,NUVYLEN_DEV_URL:''},timeout:45000});
 page=await application.firstWindow();page.on('pageerror',error=>errors.push(error.message));
 await application.evaluate(({session,shell})=>{
  globalThis.__updateFetches=[];globalThis.__updateOpened=[];globalThis.__updateOffline=false;
  const system=session.fromPartition('download-system-proxy'),original=system.fetch.bind(system);
  system.fetch=async(url,options)=>{
   if(!String(url).startsWith('https://api.github.com/repos/PpingGDZ/Nuvylen/releases?'))return original(url,options);
   globalThis.__updateFetches.push({url,headers:options.headers,credentials:options.credentials});
   if(globalThis.__updateOffline)throw new Error('检查更新失败（HTTP 503），请稍后重试。');
   return new Response(JSON.stringify([{tag_name:'components-build'},{tag_name:'v0.2.0',body:'Desktop update test\n<script>unsafe</script>'}]));
  };
  shell.openExternal=async url=>{globalThis.__updateOpened.push(url);};
 });
}
const state=()=>page.evaluate(async()=>(await window.desktop.snapshot()).value);
async function quit(){
 const exited=new Promise(resolve=>application.process().once('exit',resolve));
 await page.evaluate(()=>window.desktop.quitApp());await exited;application=null;
}
try{
 await launch();
 await page.evaluate(()=>window.desktop.saveLanguage('en'));
 await page.getByRole('heading',{name:'Before you begin, read the terms',exact:true}).waitFor();
 const before=await state();assert.equal(before.settings.autoCheckUpdates,true);
 await page.waitForTimeout(11000);
 assert.deepEqual(await application.evaluate(()=>globalThis.__updateFetches),[]);
 await page.locator('.terms-scroll').evaluate(el=>el.scrollTop=el.scrollHeight);
 await page.getByRole('checkbox').check();await page.locator('.welcome-actions .primary').click();
 if(!(await state()).components.complete){
  await application.evaluate(({dialog},directory)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[directory]});},path.resolve('.runtime/release-components'));
  await page.getByRole('button',{name:/Install from folder|Choose component folder/}).click();
 }
 await page.locator('.page-header').waitFor({timeout:90000});
 await page.locator('.update-notice').waitFor({timeout:20000});
 const requests=await application.evaluate(()=>globalThis.__updateFetches);assert.equal(requests.length,1);
 assert.equal(requests[0].credentials,'omit');
 assert.deepEqual(Object.keys(requests[0].headers).sort(),['Accept','User-Agent']);
 report.checks.push('real desktop: no request before consent; auto check starts after component setup; only public version metadata requested');
 await page.getByRole('button',{name:'View update',exact:true}).click();
 await page.getByRole('button',{name:'Go to download',exact:true}).click();
 assert.deepEqual(await application.evaluate(()=>globalThis.__updateOpened),['https://github.com/PpingGDZ/Nuvylen/releases/tag/v0.2.0']);
 await page.getByRole('button',{name:'View update',exact:true}).click();
 await page.getByRole('button',{name:'Skip this version',exact:true}).click();
 assert.equal((await state()).updates.ignored,true);
 const response=await page.evaluate(async()=>{const s=(await window.desktop.snapshot()).value;return window.desktop.saveSettings({...s.settings,autoCheckUpdates:false});});assert.equal(response.ok,true);
 const preserved=await state();await quit();
 await launch();await page.locator('.page-header').waitFor();
 const after=await state();assert.equal(after.settings.autoCheckUpdates,false);assert.equal(after.updates.ignored,true);
 assert.deepEqual(after.tasks,preserved.tasks);assert.deepEqual(after.sourcePages,preserved.sourcePages);
 assert.deepEqual(after.consent,preserved.consent);
 assert.equal(await page.locator('.update-notice').count(),0);
 await page.locator('.side-settings').click();await page.locator('.settings-nav button').last().click();
 await page.getByRole('button',{name:'Check for updates',exact:true}).click();
 await page.getByRole('button',{name:'View update',exact:true}).waitFor();
 assert.equal((await application.evaluate(()=>globalThis.__updateFetches)).length,1);
 await application.evaluate(()=>{globalThis.__updateOffline=true;});
 await page.getByRole('button',{name:'Check for updates',exact:true}).click();
 await page.locator('.inline-error').waitFor();assert.equal((await state()).updates.version,'v0.2.0');
 report.checks.push('specific release opened; ignore and opt out survive restart; manual check works while opted out; failed check preserves known release; settings/history/consent unchanged');
 assert.deepEqual(errors,[]);await quit();report.passed=true;
}catch(error){report.error=error.stack;throw error;}
finally{
 if(application)await application.close();
 if(report.passed&&path.dirname(root)===path.resolve('.runtime')&&path.basename(root).startsWith('updates-desktop-'))await fs.rm(root,{recursive:true,force:true,maxRetries:5});
 await fs.writeFile(`test-results/updates-${report.packaged?'packaged':'desktop'}.json`,JSON.stringify(report,null,2));
}
console.log(JSON.stringify(report,null,2));
