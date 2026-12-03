import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import dns from 'node:dns/promises';
import {createHash} from 'node:crypto';
import {Store,defaults} from '../electron/core.mjs';
import {DownloadEngine} from '../electron/engine.mjs';
import {guardUrl} from '../electron/network.mjs';
import {fakeIpAddress,verifiedSystemTunnel} from '../electron/system-tunnel.mjs';

// Explicit live-network check: a small, pinned public source archive, no user
// task URLs, credentials, profile, settings or background transfers.
const workspace=path.resolve(import.meta.dirname,'..');
const sources=JSON.parse(await fs.readFile(path.join(workspace,'licenses/source-manifest.json'),'utf8'));
const archive=sources.archives.find(item=>item.name.startsWith('FFmpeg-Builds recipes'));
assert.ok(archive&&archive.size<1024*1024);
const records=await dns.lookup(new URL(archive.url).hostname,{all:true});
assert.ok(records.some(record=>fakeIpAddress(record.address)),'This test requires an active fake-IP DNS tunnel.');
assert.equal(await verifiedSystemTunnel(records),true,'No verified OS tunnel route.');
const root=await fs.mkdtemp(path.join(workspace,'.runtime/Nuvylen-tunnel-test-'));
const store=new Store(path.join(root,'state'),defaults(root));
store.saveSettings({...store.settings,networkMode:'direct',allowLocalNetwork:false,concurrentTasks:1,threads:4});
const engine=new DownloadEngine(store,{});
const report={passed:false,checks:[],bytes:0};
try{
  const task=store.add({url:archive.url,title:'verified-source.tar.gz',userNamed:true});
  const started=performance.now();engine.schedule();
  const running=engine.running.get(task.id);
  assert.ok(running);
  const timeout=setTimeout(()=>void engine.pause(task.id),90000);
  try{await running.done;}finally{clearTimeout(timeout);}
  assert.equal(task.status,'completed',task.error);
  const bytes=await fs.readFile(task.outputPath);
  assert.equal(bytes.length,archive.size);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),archive.sha256);
  report.bytes=bytes.length;report.elapsedMs=Math.round(performance.now()-started);
  report.checks.push('actual DownloadEngine downloads the pinned public archive through OS TUN with local-network access disabled');
  for(const value of ['http://127.0.0.1/','http://198.18.0.1/','http://198.18.0.2/','http://192.168.1.1/'])
    await assert.rejects(guardUrl(value),{code:'SOURCE_PRIVATE_ADDRESS'});
  report.checks.push('loopback, private LAN, literal TUN adapter and gateway URLs remain blocked');
  report.passed=true;
  console.log(JSON.stringify(report,null,2));
}finally{
  await engine.shutdown();store.close();
  await fs.mkdir(path.join(workspace,'test-results'),{recursive:true});
  await fs.writeFile(path.join(workspace,'test-results/system-tunnel-real.json'),JSON.stringify(report,null,2)+'\n');
  if(path.dirname(root)!==path.join(workspace,'.runtime')||!path.basename(root).startsWith('Nuvylen-tunnel-test-'))throw new Error('Unexpected test directory.');
  await fs.rm(root,{recursive:true,force:true,maxRetries:5});
}
