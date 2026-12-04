// Optional lightweight edition / component repair: real public downloads.
// The default complete package needs no online component setup.
// The isolated session's offline phase never changes the host proxy settings.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {_electron} from 'playwright';

const root=path.resolve(import.meta.dirname,'..');
const pkg=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));
const config=JSON.parse(await fs.readFile(path.join(root,'electron/release-config.json'),'utf8'));
const catalog=JSON.parse(await fs.readFile(path.join(root,'electron/component-catalog.json'),'utf8'));
const repository=config.componentsRepository??config.githubRepository;
assert.ok(process.env.NUVYLEN_LIGHT_TEST_EXE,
  'For online repair testing, set NUVYLEN_LIGHT_TEST_EXE to an isolated lightweight fixture. Use test-bundled-first-run.mjs for the default complete edition.');
const executable=path.resolve(process.env.NUVYLEN_LIGHT_TEST_EXE);
const profile=await fs.mkdtemp(path.join(root,'.runtime/component-online-'));
const report={passed:false,scope:'optional lightweight edition / online component repair',anonymousAccess:true,repository,version:pkg.version,
  componentVersion:catalog.version,checks:[],requests:[],
  limitation:'Isolated profile on this Windows host; not clean-Windows acceptance.'};
let app;
try{
 app=await _electron.launch({executablePath:executable,args:[],
  env:{...process.env,NUVYLEN_DATA_DIR:profile,NUVYLEN_DEV_URL:''},timeout:45000});
 await app.evaluate(async({session})=>{
  const system=session.fromPartition('download-system-proxy');
  const original=system.fetch.bind(system);
  globalThis.__onlineComponentRequests=[];
  system.fetch=async(url,options)=>{
   const entry={url:String(url),credentials:options?.credentials,ok:false};
   globalThis.__onlineComponentRequests.push(entry);
   try{const response=await original(url,options);entry.status=response.status;entry.ok=response.ok;return response;}
   catch(error){entry.error=error.code||error.name;throw error;}
  };
  await system.setProxy({mode:'fixed_servers',proxyRules:'http=127.0.0.1:9;https=127.0.0.1:9',proxyBypassRules:'<-loopback>'});
 });
 const page=await app.firstWindow();
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.waitForLoadState('domcontentloaded');
 await page.getByRole('heading',{name:'开始之前，请阅读使用声明',exact:true}).waitFor();
 await page.getByRole('region',{name:'使用声明全文'}).evaluate(el=>el.scrollTop=el.scrollHeight);
 await page.getByRole('checkbox',{name:'我已阅读并同意使用声明'}).check();
 await page.getByRole('button',{name:'同意并开始使用',exact:true}).click();
 await page.getByRole('heading',{name:'完成首次运行准备',exact:true}).waitFor();
 const online=page.getByRole('button',{name:'下载并安装组件',exact:true});
 await online.click();
 await page.getByRole('alert').waitFor({timeout:60000});
 await online.waitFor({state:'visible'});
 assert.equal(await online.isEnabled(),true);
 assert.equal((await page.evaluate(()=>window.desktop.snapshot())).value.components.complete,false);
 await page.screenshot({path:path.join(root,'test-results/component-online-offline.png')});
 report.checks.push('Real network failure using an isolated unreachable proxy keeps setup blocked and allows retry; no response is mocked.');
 console.log(report.checks.at(-1));
 await app.evaluate(async({session})=>{
  const system=session.fromPartition('download-system-proxy');
  await system.closeAllConnections();
  await system.setProxy({mode:'system'});
 });
 const downloadStarted=performance.now();
 await online.click();
 await page.getByRole('progressbar').waitFor();
 await page.waitForFunction(()=>Number(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow'))>0,{},{timeout:120000});
 await page.screenshot({path:path.join(root,'test-results/component-online-downloading.png')});
 console.log('Real public component downloads report visible nonzero progress.');
 await Promise.race([
  page.getByRole('heading',{name:'下载',exact:true}).waitFor({timeout:600000}),
  page.getByRole('alert').waitFor({timeout:600000}).then(async()=>{throw new Error(await page.getByRole('alert').innerText());}),
 ]);
 const snapshot=(await page.evaluate(()=>window.desktop.snapshot())).value;
 report.downloadAndInstallMs=Math.round(performance.now()-downloadStarted);
 report.downloadBytes=catalog.files.reduce((sum,item)=>sum+item.packedSize,0);
 report.averageMiBPerSecond=Number((report.downloadBytes/1048576/(report.downloadAndInstallMs/1000)).toFixed(2));
 assert.equal(snapshot.components.complete,true);
 assert.equal(snapshot.tasks.length,0);
 const componentFolder=path.join(profile,'components');
 for(const pin of catalog.files){
  const data=await fs.readFile(path.join(componentFolder,pin.name));
  assert.equal(data.length,pin.size);
  assert.equal(createHash('sha256').update(data).digest('hex'),pin.sha256,pin.name);
 }
 report.requests=await app.evaluate(()=>globalThis.__onlineComponentRequests);
 const successful=report.requests.filter(r=>r.ok);
 assert.equal(successful.length,catalog.files.length);
 assert.ok(successful.every(r=>r.credentials==='omit'&&r.url.startsWith(`https://github.com/${repository}/releases/download/`)));
 assert.deepEqual(errors,[]);
 await page.screenshot({path:path.join(root,'test-results/component-online-complete.png')});
 report.checks.push('All ten real public assets download without account credentials, pass shipped SHA256 checks, and unlock the packaged workspace.');
 console.log(report.checks.at(-1));
 const exited=new Promise(resolve=>app.process().once('exit',resolve));
 await page.evaluate(()=>window.desktop.quitApp());await exited;app=null;
 app=await _electron.launch({executablePath:executable,args:[],
  env:{...process.env,NUVYLEN_DATA_DIR:profile,NUVYLEN_DEV_URL:''},timeout:45000});
 const restarted=await app.firstWindow();
 await restarted.getByRole('heading',{name:'下载',exact:true}).waitFor({timeout:30000});
 assert.equal((await restarted.evaluate(()=>window.desktop.snapshot())).value.components.complete,true);
 report.checks.push('Restart retains consent and verified components without repeating setup.');
 console.log(report.checks.at(-1));
 report.applicationAsarSha256=createHash('sha256').update(await fs.readFile(path.join(path.dirname(executable),'resources/app.asar'))).digest('hex');
 report.passed=true;
}catch(error){
 report.error=error.message;
 throw error;
}finally{
 if(app){
  const exited=new Promise(resolve=>app.process().once('exit',resolve));
  try{const page=await app.firstWindow();await page.evaluate(()=>window.desktop.quitApp());await exited;}
  catch{await app.close().catch(()=>{});}
 }
 await fs.writeFile(path.join(root,'test-results/online-components-verification.json'),JSON.stringify(report,null,2)+'\n');
}
