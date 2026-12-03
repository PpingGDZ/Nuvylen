import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import dns from 'node:dns/promises';
import {createHash} from 'node:crypto';
import {_electron} from 'playwright';
import {Components} from '../electron/components.mjs';
import {fakeIpAddress,verifiedSystemTunnel} from '../electron/system-tunnel.mjs';

// Run explicitly on Windows with fake-IP TUN enabled. This uses an isolated
// application profile, a pinned public 120 KB archive and reviewed local packs.
const workspace=path.resolve(import.meta.dirname,'..');
const manifest=JSON.parse(await fs.readFile(path.join(workspace,'licenses/source-manifest.json'),'utf8'));
const archive=manifest.archives.find(item=>item.name.startsWith('FFmpeg-Builds recipes'));
assert.ok(archive&&archive.size<1024*1024);
const addresses=await dns.lookup(new URL(archive.url).hostname,{all:true});
assert.ok(addresses.some(item=>fakeIpAddress(item.address)));
assert.equal(await verifiedSystemTunnel(addresses),true);
const root=await fs.mkdtemp(path.join(workspace,'.runtime/Nuvylen-packaged-tunnel-'));
const report={passed:false,checks:[],bytes:0};
let app;
try{
  const catalog=JSON.parse(await fs.readFile(path.join(workspace,'electron/component-catalog.json'),'utf8'));
  const executable=path.resolve(process.env.NUVYLEN_TEST_EXE||path.join(workspace,'release/Nuvylen-0.1.2/Nuvylen.exe'));
  const components=new Components(path.join(path.dirname(executable),'resources/engines'),
    path.join(workspace,'.runtime/release-components'),path.join(root,'components'),catalog);
  assert.equal((await components.repair(null)).complete,true);
  app=await _electron.launch({executablePath:executable,args:[],env:{...process.env,NUVYLEN_DATA_DIR:root,NUVYLEN_DEV_URL:''},timeout:45000});
  const page=await app.firstWindow();
  await page.getByRole('heading',{name:'开始之前，请阅读使用声明'}).waitFor();
  await page.getByRole('region',{name:'使用声明全文'}).evaluate(el=>el.scrollTop=el.scrollHeight);
  await page.getByRole('checkbox',{name:'我已阅读并同意使用声明'}).check();
  await page.getByRole('button',{name:'同意并开始使用',exact:true}).click();
  await page.getByRole('heading',{name:'下载',exact:true}).waitFor();
  const saved=await page.evaluate(async folder=>{
    const s=(await window.desktop.snapshot()).value;
    return window.desktop.saveSettings({...s.settings,networkMode:'system',allowLocalNetwork:false,
      saveDir:folder,cacheDir:folder,notifications:false,concurrentTasks:1});
  },path.join(root,'downloads'));
  assert.equal(saved.ok,true,saved.error);
  report.systemProxy=await app.evaluate(async({session},url)=>session.fromPartition('download-system-proxy').resolveProxy(url),archive.url);
  const started=performance.now();
  const added=await page.evaluate(url=>window.desktop.addTasks({items:[{url,title:'public-recipe.tar.gz'}],startNow:true}),archive.url);
  assert.equal(added.ok,true,added.error);
  const taskId=added.value[0];
  let snapshot,task;
  const deadline=performance.now()+90000;
  do{
    snapshot=(await page.evaluate(()=>window.desktop.snapshot())).value;
    task=snapshot.tasks.find(item=>item.id===taskId);
    if(['completed','failed'].includes(task?.status))break;
    await new Promise(resolve=>setTimeout(resolve,200));
  }while(performance.now()<deadline);
  assert.equal(task.status,'completed',task.error);
  const bytes=await fs.readFile(task.outputPath);
  assert.equal(bytes.length,archive.size);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),archive.sha256);
  assert.equal(snapshot.settings.allowLocalNetwork,false);
  report.bytes=bytes.length;
  report.elapsedMs=Math.round(performance.now()-started);
  report.checks.push('actual packaged Electron system session downloads through the verified OS TUN with LAN access disabled');
  report.checks.push('downloaded bytes match the pinned public source SHA256');
  await page.screenshot({path:path.join(workspace,'test-results/packaged-system-tunnel.png')});
  const exited=new Promise(resolve=>app.process().once('exit',resolve));
  await page.evaluate(()=>window.desktop.quitApp());
  await exited;app=null;
  report.passed=true;
  console.log(JSON.stringify(report,null,2));
}catch(error){
  report.error=error.stack;throw error;
}finally{
  if(app)await app.close();
  await fs.mkdir(path.join(workspace,'test-results'),{recursive:true});
  await fs.writeFile(path.join(workspace,'test-results/packaged-system-tunnel.json'),JSON.stringify(report,null,2)+'\n');
  if(path.dirname(root)!==path.join(workspace,'.runtime')||!path.basename(root).startsWith('Nuvylen-packaged-tunnel-'))
    throw new Error('Unexpected test directory.');
  await fs.rm(root,{recursive:true,force:true,maxRetries:5});
}
