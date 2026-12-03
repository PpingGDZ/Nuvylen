import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {Store,defaults,ownedWorkDir} from '../electron/core.mjs';
import {DownloadEngine} from '../electron/engine.mjs';
import {inspectSource} from '../electron/network.mjs';

test('ordinary files are saved byte-for-byte using server filename without media tools',async()=>{
 const root=await fsp.mkdtemp(path.join(os.tmpdir(),'nuvylen-files-'));
 const payload=Buffer.alloc(6*1024*1024+37);for(let i=0;i<payload.length;i++)payload[i]=(i*31+17)%251;
 const requests=[];
 const server=http.createServer((req,res)=>{
  requests.push(req.headers.range||'full');
  const range=req.headers.range;
  if(range){const m=range.match(/^bytes=(\d+)-(\d+)$/);if(!m){res.writeHead(416);return res.end();}const start=Number(m[1]),end=Number(m[2]);res.writeHead(206,{'Content-Length':end-start+1,'Content-Range':`bytes ${start}-${end}/${payload.length}`,'Accept-Ranges':'bytes','ETag':'"fixture-v1"','Content-Disposition':"attachment; filename*=UTF-8''fixture%20asset.zip"});return res.end(payload.subarray(start,end+1));}
  res.writeHead(200,{'Content-Length':payload.length,'Accept-Ranges':'bytes','ETag':'"fixture-v1"','Content-Disposition':"attachment; filename*=UTF-8''fixture%20asset.zip"});res.end(payload);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const store=new Store(path.join(root,'state'),defaults(root));store.saveSettings({...store.settings,networkMode:'direct',allowLocalNetwork:true,threads:4,globalConnections:4,concurrentTasks:1,cleanup:false});
 const engine=new DownloadEngine(store,{re:'missing-re.exe',ffmpeg:'missing-ffmpeg.exe',ffprobe:'missing-ffprobe.exe'});
 try{
  const task=store.add({url:`http://127.0.0.1:${server.address().port}/download?id=1`,title:'download'});engine.schedule();
  const until=Date.now()+15000;while(task.status!=='completed'&&task.status!=='failed'&&Date.now()<until)await new Promise(r=>setTimeout(r,25));
  assert.equal(task.status,'completed',task.error);
  assert.equal(task.outputPath,path.join(root,'Videos','fixture asset.zip'));
  assert.deepEqual(await fsp.readFile(task.outputPath),payload);
  assert.ok(requests.filter(r=>r!=='full').length>=2,'large file should use validated byte ranges');
  assert.equal(task.output,'zip');
  assert.equal(fs.existsSync(ownedWorkDir(task.cacheRoot,task.id)),true,'cleanup is disabled for this test');
 }finally{await engine.shutdown();store.close();await new Promise(resolve=>server.close(resolve));await fsp.rm(root,{recursive:true,force:true});}
});

test('range is ignored by server: downloader safely falls back to a full response',async()=>{
 const root=await fsp.mkdtemp(path.join(os.tmpdir(),'nuvylen-files-fallback-'));
 const payload=Buffer.alloc(5*1024*1024,91);let ranged=0;
 const server=http.createServer((req,res)=>{if(req.headers.range)ranged++;res.writeHead(200,{'Content-Length':payload.length,'ETag':'"no-range"','Content-Disposition':'attachment; filename="plain.mp4"'});res.end(payload);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const store=new Store(path.join(root,'state'),defaults(root));store.saveSettings({...store.settings,networkMode:'direct',allowLocalNetwork:true,threads:4,globalConnections:4,cleanup:false});const engine=new DownloadEngine(store,{});
 try{const task=store.add({url:`http://127.0.0.1:${server.address().port}/asset`,title:'asset'});engine.schedule();const until=Date.now()+15000;while(!['completed','failed'].includes(task.status)&&Date.now()<until)await new Promise(r=>setTimeout(r,25));assert.equal(task.status,'completed',task.error);assert.equal(ranged,1);assert.deepEqual(await fsp.readFile(task.outputPath),payload);assert.equal(path.extname(task.outputPath),'.mp4');}
 finally{await engine.shutdown();store.close();await new Promise(resolve=>server.close(resolve));await fsp.rm(root,{recursive:true,force:true});}
});

test('extensionless signed URLs infer a useful extension from the response MIME type',async()=>{
 const root=await fsp.mkdtemp(path.join(os.tmpdir(),'nuvylen-mime-name-')),payload=Buffer.from('%PDF-1.7 test fixture');
 const server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Length':payload.length,'Content-Type':'application/pdf'});res.end(payload);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{const info=await inspectSource(`http://127.0.0.1:${server.address().port}/download?token=fixture`,{...defaults(root),networkMode:'direct',allowLocalNetwork:true});assert.equal(info.kind,'file');assert.equal(info.extension,'pdf');assert.equal(info.title,'download');}
 finally{await new Promise(resolve=>server.close(resolve));await fsp.rm(root,{recursive:true,force:true});}
});

async function waitForTerminal(task,timeout=30000){const until=Date.now()+timeout;while(!['completed','failed','paused'].includes(task.status)&&Date.now()<until)await new Promise(r=>setTimeout(r,25));return task.status;}
function respondRange(req,res,payload,{delayMs=0,chunkSize=128*1024,fast=false}={}){
 const m=(req.headers.range||'').match(/^bytes=(\d+)-(\d+)$/);if(!m){res.writeHead(416);return res.end();}
 const start=Number(m[1]),end=Number(m[2]);res.writeHead(206,{'Content-Length':end-start+1,'Content-Range':`bytes ${start}-${end}/${payload.length}`,'ETag':'"stable-file-v1"','Accept-Ranges':'bytes','Content-Type':'application/octet-stream'});
 if(fast){res.end(payload.subarray(start,end+1));return;}
 let offset=start,timer;const send=()=>{if(res.destroyed)return;const next=Math.min(end+1,offset+chunkSize);res.write(payload.subarray(offset,next));offset=next;if(offset>end)res.end();else timer=setTimeout(send,delayMs);};res.once('close',()=>clearTimeout(timer));send();
}

test('continuous slow range data may take longer than idle timeout and still completes',async()=>{
 const root=await fsp.mkdtemp(path.join(os.tmpdir(),'nuvylen-slow-range-')),payload=Buffer.alloc(8*1024*1024);for(let i=0;i<payload.length;i++)payload[i]=i%239;
 const server=http.createServer((req,res)=>{if(req.headers.range==='bytes=0-0')return respondRange(req,res,payload,{fast:true});if(req.headers.range)return respondRange(req,res,payload,{delayMs:400,chunkSize:128*1024});res.writeHead(200,{'Content-Length':payload.length,'ETag':'"stable-file-v1"'});res.end(payload.subarray(0,8192));});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const store=new Store(path.join(root,'state'),defaults(root));store.saveSettings({...store.settings,networkMode:'direct',allowLocalNetwork:true,threads:4,globalConnections:4,concurrentTasks:1,timeout:5,retries:1,cleanup:false});const engine=new DownloadEngine(store,{});
 try{const task=store.add({url:`http://127.0.0.1:${server.address().port}/slow.bin`,title:'slow'});engine.schedule();assert.equal(await waitForTerminal(task,20000),'completed',task.error);assert.deepEqual(await fsp.readFile(task.outputPath),payload);assert.ok(task.downloaded===payload.length);}
 finally{await engine.shutdown();store.close();await new Promise(resolve=>server.close(resolve));await fsp.rm(root,{recursive:true,force:true});}
});

test('redirect destination may rotate between inspection and each range request',async()=>{
 const root=await fsp.mkdtemp(path.join(os.tmpdir(),'nuvylen-rotate-redirect-')),payload=Buffer.alloc(5*1024*1024,46);let generation=0;
 const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost');if(u.pathname==='/start'){generation++;res.writeHead(302,{Location:`/asset?generation=${generation}`});return res.end();}if(u.pathname==='/asset'){if(req.headers.range)return respondRange(req,res,payload,{fast:true});res.writeHead(200,{'Content-Length':payload.length,'ETag':'"stable-file-v1"'});return res.end(payload);}res.writeHead(404);res.end();});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const store=new Store(path.join(root,'state'),defaults(root));store.saveSettings({...store.settings,networkMode:'direct',allowLocalNetwork:true,threads:4,globalConnections:4,timeout:5,cleanup:false});const engine=new DownloadEngine(store,{});
 try{const task=store.add({url:`http://127.0.0.1:${server.address().port}/start`,title:'redirect'});engine.schedule();assert.equal(await waitForTerminal(task,15000),'completed',task.error);assert.deepEqual(await fsp.readFile(task.outputPath),payload);assert.ok(generation>=5,`expected redirects to be followed on each request, got ${generation}`);}
 finally{await engine.shutdown();store.close();await new Promise(resolve=>server.close(resolve));await fsp.rm(root,{recursive:true,force:true});}
});

test('range protocol change after probe falls back to verified single-stream response',async()=>{
 const root=await fsp.mkdtemp(path.join(os.tmpdir(),'nuvylen-range-change-')),payload=Buffer.alloc(5*1024*1024,133);let workerRangeSeen=false;
 const server=http.createServer((req,res)=>{const range=req.headers.range;if(range==='bytes=0-0')return respondRange(req,res,payload,{fast:true});if(range){workerRangeSeen=true;res.writeHead(200,{'Content-Length':payload.length,'ETag':'"stable-file-v1"'});return res.end(payload);}res.writeHead(200,{'Content-Length':payload.length,'ETag':'"stable-file-v1"'});res.end(payload);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const store=new Store(path.join(root,'state'),defaults(root));store.saveSettings({...store.settings,networkMode:'direct',allowLocalNetwork:true,threads:4,globalConnections:4,cleanup:false});const engine=new DownloadEngine(store,{});
 try{const task=store.add({url:`http://127.0.0.1:${server.address().port}/changing.bin`,title:'change'});engine.schedule();assert.equal(await waitForTerminal(task),'completed',task.error);assert.ok(workerRangeSeen);assert.deepEqual(await fsp.readFile(task.outputPath),payload);assert.ok(task.logs.some(x=>/安全切换为单连接/.test(x)));}
 finally{await engine.shutdown();store.close();await new Promise(resolve=>server.close(resolve));await fsp.rm(root,{recursive:true,force:true});}
});

test('transient range server errors are retried before failing the task',async()=>{
 const root=await fsp.mkdtemp(path.join(os.tmpdir(),'nuvylen-range-retry-')),payload=Buffer.alloc(5*1024*1024,71);let injected=false;
 const server=http.createServer((req,res)=>{if(req.headers.range==='bytes=0-0')return respondRange(req,res,payload,{fast:true});if(req.headers.range&&!injected){injected=true;res.writeHead(503);return res.end();}if(req.headers.range)return respondRange(req,res,payload,{fast:true});res.writeHead(200,{'Content-Length':payload.length,'ETag':'"stable-file-v1"'});res.end(payload);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const store=new Store(path.join(root,'state'),defaults(root));store.saveSettings({...store.settings,networkMode:'direct',allowLocalNetwork:true,threads:4,globalConnections:4,retries:2,timeout:5,cleanup:false});const engine=new DownloadEngine(store,{});
 try{const task=store.add({url:`http://127.0.0.1:${server.address().port}/retry.bin`,title:'retry'});engine.schedule();assert.equal(await waitForTerminal(task),'completed',task.error);assert.ok(injected);assert.deepEqual(await fsp.readFile(task.outputPath),payload);}
 finally{await engine.shutdown();store.close();await new Promise(resolve=>server.close(resolve));await fsp.rm(root,{recursive:true,force:true});}
});

test('pause and resume reuses verified ranges and retained incomplete pieces',async()=>{
 const root=await fsp.mkdtemp(path.join(os.tmpdir(),'nuvylen-range-resume-')),payload=Buffer.alloc(8*1024*1024);for(let i=0;i<payload.length;i++)payload[i]=(i*13)%251;let fast=false;let firstRangeRequests=0;
 const server=http.createServer((req,res)=>{const m=(req.headers.range||'').match(/^bytes=(\d+)-(\d+)$/);if(m){const start=Number(m[1]);if(start===0&&Number(m[2])>0)firstRangeRequests++;return respondRange(req,res,payload,{fast:fast||start===0,delayMs:300,chunkSize:128*1024});}res.writeHead(200,{'Content-Length':payload.length,'ETag':'"stable-file-v1"'});res.end(payload.subarray(0,8192));});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const store=new Store(path.join(root,'state'),defaults(root));store.saveSettings({...store.settings,networkMode:'direct',allowLocalNetwork:true,threads:4,globalConnections:4,concurrentTasks:1,timeout:5,retries:1,cleanup:false});const engine=new DownloadEngine(store,{});
 try{const task=store.add({url:`http://127.0.0.1:${server.address().port}/resume.bin`,title:'resume'});engine.schedule();const until=Date.now()+12000;while(task.downloaded<2*1024*1024&&!['completed','failed','paused'].includes(task.status)&&Date.now()<until)await new Promise(r=>setTimeout(r,25));assert.ok(task.downloaded>=2*1024*1024,`first complete range did not reach progress: ${task.status} ${task.error}; ${task.logs.join(' | ')}`);await engine.pause(task.id);assert.equal(task.status,'paused');const partDir=path.join(ownedWorkDir(task.cacheRoot,task.id),'source','input.bin.ranges');const manifest=JSON.parse(await fsp.readFile(path.join(partDir,'manifest.json'),'utf8'));assert.ok(manifest.done.includes(0));const countBefore=firstRangeRequests;fast=true;engine.queue(task);engine.schedule();assert.equal(await waitForTerminal(task,15000),'completed',task.error);assert.equal(firstRangeRequests,countBefore,'completed range should be reused');assert.deepEqual(await fsp.readFile(task.outputPath),payload);}
 finally{await engine.shutdown();store.close();await new Promise(resolve=>server.close(resolve));await fsp.rm(root,{recursive:true,force:true});}
});

test('a true idle stall fails clearly instead of using a whole-transfer deadline',async()=>{
 const root=await fsp.mkdtemp(path.join(os.tmpdir(),'nuvylen-idle-stall-')),payload=Buffer.alloc(1024*1024,24);let fullRequests=0;
 const server=http.createServer((req,res)=>{fullRequests++;res.writeHead(200,{'Content-Length':payload.length,'ETag':'"stall-v1"'});res.write(payload.subarray(0,8192));if(fullRequests===1)return res.end();const timer=setTimeout(()=>{if(!res.destroyed)res.end(payload.subarray(8192));},6000);res.once('close',()=>clearTimeout(timer));});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const store=new Store(path.join(root,'state'),defaults(root));store.saveSettings({...store.settings,networkMode:'direct',allowLocalNetwork:true,threads:1,globalConnections:1,concurrentTasks:1,timeout:5,retries:0,cleanup:false});const engine=new DownloadEngine(store,{});
 try{const task=store.add({url:`http://127.0.0.1:${server.address().port}/stall.bin`,title:'stall'});engine.schedule();assert.equal(await waitForTerminal(task,12000),'failed');assert.match(task.error,/连续 5 秒没有收到数据/);}
 finally{await engine.shutdown();store.close();await new Promise(resolve=>server.close(resolve));await fsp.rm(root,{recursive:true,force:true});}
});
