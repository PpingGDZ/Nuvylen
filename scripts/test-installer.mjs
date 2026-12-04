import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {_electron} from 'playwright';
const execute=promisify(execFile);
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
const root=await fs.mkdtemp(path.resolve('.runtime/Nuvylen-installer-test-'));
const install=path.join(root,'Nuvylen'),profile=path.join(root,'profile');
const setup=path.resolve('release/Nuvylen-0.1.2-win-x64-setup.exe');
const guid='d8db8301-283d-594e-b247-c2f14975d4f5';
const keys=[`HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${guid}`,`HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${guid}`];
for(const key of keys){
 let existing=false;try{await execute('reg.exe',['query',key],{windowsHide:true});existing=true;}catch{}
 if(existing)throw new Error('Nuvylen already has an installed version. Refusing to replace its installer registration for this test.');
}
const report={root,checks:[],status:'running'};
let app,installed=false;
async function run(file,args){
 const child=spawn(file,args,{windowsHide:true,stdio:'ignore'});
 const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
 assert.equal(code,0,`${path.basename(file)} exit code`);
}
async function installApp(){await run(setup,['/S','/currentuser','/NuvylenNoShortcuts',`/D=${install}`]);installed=true;await fs.access(path.join(install,'Nuvylen.exe'));}
async function launch(){
 app=await _electron.launch({executablePath:path.join(install,'Nuvylen.exe'),args:[],env:{...process.env,NUVYLEN_DATA_DIR:profile,NUVYLEN_DEV_URL:''},timeout:45000});
 return app.firstWindow();
}
async function quit(page){const exit=new Promise(resolve=>app.process().once('exit',resolve));await page.evaluate(()=>window.desktop.quitApp());await exit;app=null;}
try{
 await installApp();
 const registration=await execute('reg.exe',['query',`HKCU\\Software\\${guid}`,'/v','InstallLocation'],{windowsHide:true});
 assert.ok(registration.stdout.toLowerCase().includes(install.toLowerCase()));
 const executableInfo=await execute('powershell.exe',['-NoProfile','-Command',`(Get-Item -LiteralPath '${path.join(install,'Nuvylen.exe').replaceAll("'","''")}').VersionInfo.ProductName`],{windowsHide:true});
 assert.match(executableInfo.stdout,/Nuvylen/);
 report.checks.push('installer accepts the chosen folder, registers uninstallation and embeds the Nuvylen executable identity');
 let page=await launch();
 await page.getByRole('heading',{name:'开始之前，请阅读使用声明'}).waitFor();
 await page.getByRole('region',{name:'使用声明全文'}).evaluate(el=>el.scrollTop=el.scrollHeight);
 await page.getByRole('checkbox',{name:'我已阅读并同意使用声明'}).check();
 await page.getByRole('button',{name:'同意并开始使用',exact:true}).click();
 assert.equal((await page.evaluate(()=>window.desktop.snapshot())).value.components.complete,true,
  'The complete installer must extract all required components during installation');
 await page.getByRole('heading',{name:'下载',exact:true}).waitFor({timeout:90000});
 await page.evaluate(async()=>{const s=(await window.desktop.snapshot()).value;await window.desktop.saveSettings({...s.settings,theme:'dark',networkMode:'direct',notifications:false});await window.desktop.addTasks({items:[{url:'https://example.invalid/history.zip',title:'升级记录测试'}],startNow:false});});
 const before=(await page.evaluate(()=>window.desktop.snapshot())).value;
 await quit(page);
 const dbfile=path.join(profile,'nuvylen.sqlite'),beforeHash=createHash('sha256').update(await fs.readFile(dbfile)).digest('hex');
 await installApp();
 assert.equal(createHash('sha256').update(await fs.readFile(dbfile)).digest('hex'),beforeHash,'overwrite installer must not touch user database');
 page=await launch();await page.getByRole('heading',{name:'下载',exact:true}).waitFor();
 const after=(await page.evaluate(()=>window.desktop.snapshot())).value;
 assert.equal(after.settings.theme,'dark');assert.equal(after.settings.networkMode,'direct');
 assert.equal(after.consent.required,false);assert.equal(after.components.complete,true);
 assert.equal(after.tasks[0].id,before.tasks[0].id);
 await quit(page);
 report.checks.push('overwrite installation preserves the exact database, settings, consent, installed components and task IDs without uninstalling first');
 await run(path.join(install,'Uninstall Nuvylen.exe'),['/S',`_?=${install}`]);installed=false;
 const db=new DatabaseSync(dbfile,{readOnly:true});
 try{assert.equal(JSON.parse(db.prepare('SELECT data FROM tasks').get().data).id,before.tasks[0].id);}finally{db.close();}
 await fs.access(path.join(profile,'components')).then(()=>assert.fail('complete edition must not install a second component copy'),error=>assert.equal(error.code,'ENOENT'));
 await fs.access(path.join(install,'resources','engines','ffmpeg.exe')).then(()=>assert.fail('uninstall must remove bundled components'),error=>assert.equal(error.code,'ENOENT'));
 let registered=true;try{await execute('reg.exe',['query',keys[0]],{windowsHide:true});}catch{registered=false;}
 assert.equal(registered,false);
 report.checks.push('uninstall removes its registration and bundled components while preserving user history and settings');
 report.status='passed';console.log(report.checks.join('\n'));
}catch(error){report.status='failed';report.error=error.stack;throw error;}
finally{
 if(app)await app.close();
 if(installed)await run(path.join(install,'Uninstall Nuvylen.exe'),['/S',`_?=${install}`]).catch(()=>{});
 await fs.writeFile('test-results/installer.json',JSON.stringify(report,null,2));
 const relative=path.relative(path.resolve('.runtime'),root);
 if(report.status==='passed'&&relative.startsWith('Nuvylen-installer-test-')&&!relative.includes(path.sep))
  await fs.rm(root,{recursive:true,force:true,maxRetries:5});
}
