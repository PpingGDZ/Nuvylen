import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import fsp from 'node:fs/promises';
import {downloadFileRanges} from '../electron/file-ranges.mjs';
import {RequestGate,idleWatchdog,writeAll} from '../electron/transfer-control.mjs';

const size=8*1024*1024+79;
const payload=Buffer.alloc(size);for(let i=0;i<size;i++)payload[i]=(i*17+3)%251;
async function fixture(handler){
 const root=await fsp.mkdtemp(path.join(os.tmpdir(),'nuvylen-ranges-'));
 const server=http.createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const task={logs:[],downloaded:0},engine={update:(task,patch)=>Object.assign(task,patch),log:(task,line)=>task.logs.push(line)};
 const run={cancelled:false,abort:new AbortController()};
 const settings={networkMode:'direct',allowLocalNetwork:true,timeout:5,retries:2,userAgent:'Nuvylen-test'};
 const url=`http://127.0.0.1:${server.address().port}/file`,file=path.join(root,'input.bin');
 return{root,server,task,engine,run,settings,url,file,
  start:(threads=8)=>downloadFileRanges(engine,task,run,{total:size},{},settings,file,url,threads,async()=>{}),
  async close(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await fsp.rm(root,{recursive:true,force:true});}};
}
function range(req,res,etag='"v1"'){
 const match=req.headers.range.match(/^bytes=(\d+)-(\d+)$/);const start=Number(match[1]),end=Number(match[2]);
 res.writeHead(206,{'Content-Length':end-start+1,'Content-Range':`bytes ${start}-${end}/${size}`,'ETag':etag});return{start,end};
}
async function disconnectAfterCommit(res,file,offset){
 const deadline=Date.now()+3000;
 while(!res.destroyed&&Date.now()<deadline){try{if((await fsp.stat(file)).size>=offset)break;}catch{}await new Promise(resolve=>setTimeout(resolve,5));}
 res.destroy();
}

test('interrupted partial range resumes at the next byte without downloading it twice',async()=>{
 const requests=[];let injected=false,wire=0,resumeAt;
 const f=await fixture((req,res)=>{
  const {start,end}=range(req,res);requests.push({start,end});
  if(start===0&&end===0)return res.end(payload.subarray(0,1));
  if(!injected){injected=true;const next=start+96*1024;resumeAt=next;wire+=next-start;res.write(payload.subarray(start,next));return void disconnectAfterCommit(res,path.join(`${f.file}.ranges`,`${Math.floor(start/(2*1024*1024))}.part`),next%(2*1024*1024));}
  wire+=end-start+1;res.end(payload.subarray(start,end+1));
 });
 try{
  assert.equal(await f.start(),true);assert.deepEqual(await fsp.readFile(f.file),payload);
  assert.ok(requests.some(r=>r.start===resumeAt),JSON.stringify(requests));assert.equal(wire,size,'retry should not redownload committed bytes');
 }finally{await f.close();}
});

test('pause preserves partial blocks and a different connection count reuses them',async()=>{
 let slow=true;const requests=[];
 const f=await fixture((req,res)=>{
  const {start,end}=range(req,res);requests.push({start,end});
  if(!slow||end===0)return res.end(payload.subarray(start,end+1));
  let offset=start,timer;const send=()=>{if(res.destroyed)return;const next=Math.min(end+1,offset+64*1024);res.write(payload.subarray(offset,next));offset=next;if(offset>end)res.end();else timer=setTimeout(send,80);};res.once('close',()=>clearTimeout(timer));send();
 });
 try{
  const pending=f.start(4);const until=Date.now()+5000;
  while(f.task.downloaded<256*1024&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,20));
  f.run.cancelled=true;f.run.abort.abort();await assert.rejects(pending,/cancelled/);
  const dir=`${f.file}.ranges`,manifest=JSON.parse(await fsp.readFile(path.join(dir,'manifest.json'),'utf8'));
  const prior=[];for(const name of await fsp.readdir(dir)){if(name.endsWith('.part'))prior.push({index:Number(name.split('.')[0]),size:(await fsp.stat(path.join(dir,name))).size});}
  assert.ok(prior.some(p=>p.size>0&&p.size<manifest.chunkSize));
  const first=requests.length;slow=false;f.run.cancelled=false;f.run.abort=new AbortController();
  assert.equal(await f.start(2),true);assert.deepEqual(await fsp.readFile(f.file),payload);
  for(const part of prior){if(part.size&&part.size<Math.min(manifest.chunkSize,size-part.index*manifest.chunkSize))assert.ok(requests.slice(first).some(r=>r.start===part.index*manifest.chunkSize+part.size));}
 }finally{await f.close();}
});

test('retry exhaustion preserves other completed blocks and partial bytes',async()=>{
 let failing=true;const requests=[];
 const f=await fixture((req,res)=>{
  const {start,end}=range(req,res);requests.push({start,end});
  if(failing&&start>=2*1024*1024&&start<4*1024*1024){res.write(payload.subarray(start,start+32768));return setTimeout(()=>res.destroy(),20);}
  res.end(payload.subarray(start,end+1));
 });
 try{
  f.settings.retries=0;await assert.rejects(f.start(),/已保留/);
  const names=await fsp.readdir(`${f.file}.ranges`);assert.ok(names.includes('manifest.json'));
  const partial=(await fsp.stat(path.join(`${f.file}.ranges`,'1.part'))).size;assert.ok(partial>0);
  failing=false;assert.equal(await f.start(),true);assert.deepEqual(await fsp.readFile(f.file),payload);
  assert.ok(requests.some(r=>r.start===2*1024*1024+partial));
 }finally{await f.close();}
});

test('legacy fixed-part cache is resumed and migrated without discarding partials',async()=>{
 const requests=[];const f=await fixture((req,res)=>{const {start,end}=range(req,res);requests.push({start,end});res.end(payload.subarray(start,end+1));});
 try{
  const chunk=Math.ceil(size/4),offset=123456,dir=`${f.file}.ranges`;await fsp.mkdir(dir);
  await fsp.writeFile(path.join(dir,'manifest.json'),JSON.stringify({identity:JSON.stringify({url:f.url,total:size,validator:'"v1"'}),done:[0]}));
  await fsp.writeFile(path.join(dir,'0.part'),payload.subarray(0,chunk));await fsp.writeFile(path.join(dir,'1.part'),payload.subarray(chunk,chunk+offset));
  f.task.logs=['开始任务；网络=system；每任务连接=4；','开始任务；网络=system；每任务连接=8；'];
  assert.equal(await f.start(8),true);assert.deepEqual(await fsp.readFile(f.file),payload);
  assert.ok(requests.some(r=>r.start===chunk+offset));assert.equal(requests.filter(r=>r.start===0&&r.end>0).length,0);
 }finally{await f.close();}
});

test('changed validator never appends bytes from a different file',async()=>{
 let changed=false;const f=await fixture((req,res)=>{const {start,end}=range(req,res,changed?'"v2"':'"v1"');res.end(payload.subarray(start,end+1));});
 try{
  const dir=`${f.file}.ranges`;await fsp.mkdir(dir);await fsp.writeFile(path.join(dir,'manifest.json'),JSON.stringify({version:2,identity:JSON.stringify({url:f.url,total:size,validator:'"v1"'}),chunkSize:2*1024*1024,done:[]}));
  const old=Buffer.from('old-partial');await fsp.writeFile(path.join(dir,'0.part'),old);
  // Probe validates v1; the server changes the resource on worker requests.
  f.server.removeAllListeners('request');f.server.on('request',(req,res)=>{const {start,end}=range(req,res,req.headers.range==='bytes=0-0'?'"v1"':'"v2"');res.end(payload.subarray(start,end+1));});
  assert.equal(await f.start(),false);assert.deepEqual(await fsp.readFile(path.join(dir,'0.part')),old);await assert.rejects(fsp.stat(f.file),{code:'ENOENT'});
 }finally{await f.close();}
});

test('queue time does not consume an admitted request idle timeout and cancellation removes waiters',async()=>{
 const gate=new RequestGate(1),hold=await gate.acquire();const idle=idleWatchdog(.05);idle.pause();
 const queued=gate.acquire(idle.signal);await new Promise(resolve=>setTimeout(resolve,100));assert.equal(idle.signal.aborted,false);
 hold();const release=await queued;idle.reset();assert.equal(idle.signal.aborted,false);release();idle.close();
 const hold2=await gate.acquire(),abort=new AbortController();const cancelled=gate.acquire(abort.signal);abort.abort();await assert.rejects(cancelled);hold2();assert.equal(gate.active,0);assert.equal(gate.waiters.length,0);
});

test('short disk writes are completed without losing bytes',async()=>{
 const saved=[];const fd={async write(chunk,offset,length){const n=Math.min(3,length);saved.push(chunk.subarray(offset,offset+n));return{bytesWritten:n};}};
 const data=Buffer.from('partial-write-regression');await writeAll(fd,data);assert.deepEqual(Buffer.concat(saved),data);
});

test('a combined response interrupted across a block boundary resumes at its exact byte',async()=>{
 const requests=[];let injected=false,wire=0,resumeAt;
 const f=await fixture((req,res)=>{
  const {start,end}=range(req,res);requests.push({start,end});if(end===0)return res.end(payload.subarray(0,1));
  if(!injected&&end-start+1>2*1024*1024+65536){injected=true;const next=start+2*1024*1024+65536;resumeAt=next;wire+=next-start;res.write(payload.subarray(start,next));return void disconnectAfterCommit(res,path.join(`${f.file}.ranges`,`${Math.floor(next/(2*1024*1024))}.part`),next%(2*1024*1024));}
  wire+=end-start+1;res.end(payload.subarray(start,end+1));
 });
 try{
  assert.equal(await f.start(1),true,f.task.logs.join('\n'));assert.ok(injected,'a fast connection should combine adjacent blocks');
  assert.ok(requests.some(r=>r.start===resumeAt),JSON.stringify({resumeAt,requests}));assert.equal(wire,size);
  assert.deepEqual(await fsp.readFile(f.file),payload);
 }finally{await f.close();}
});
