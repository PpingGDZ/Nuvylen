import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {azureSas,sameResumeUrl,sameFileIdentity,sourceHttpError,planSignedRanges} from '../electron/signed-download.mjs';
import {transferFailureReason} from '../electron/transfer-control.mjs';
import {downloadFileRanges} from '../electron/file-ranges.mjs';
import {DownloadEngine} from '../electron/engine.mjs';
import {Store,defaults,ownedWorkDir} from '../electron/core.mjs';

const sas=(signature='old',expiry='2026-12-02T09:13:19Z')=>
  `https://fixture.blob.core.windows.net/container/download.zip?sv=2025-11-05&sp=r&sr=b&sig=${signature}&se=${encodeURIComponent(expiry)}`;
const total=16*1024*1024+57,block=2*1024*1024;
const payload=Buffer.alloc(total);
for(let i=0;i<total;i++)payload[i]=(i*7+17)%251;

test('only verified expiry becomes an expired-link error',()=>{
  const expired=sourceHttpError(new Response('',{status:403,headers:{Date:'Wed, 02 Dec 2026 09:13:22 GMT'}}),sas());
  assert.equal(expired.code,'SOURCE_LINK_EXPIRED');assert.match(expired.message,/缓存已保留/);
  for(const [status,date,url]of [
    [403,'Wed, 02 Dec 2026 09:10:00 GMT',sas()],
    [403,'invalid',sas()],
    [401,'Wed, 02 Dec 2026 09:13:22 GMT',sas()],
    [403,'Wed, 02 Dec 2026 09:13:22 GMT',sas().replace('blob.core.windows.net','example.org')]
  ])assert.notEqual(sourceHttpError(new Response('',{status,headers:{Date:date}}),url).code,'SOURCE_LINK_EXPIRED');
});

test('rotating credentials require identical resource selectors, strong ETag and length to reuse cache',()=>{
  const old=sas(),fresh=sas('new','2026-12-02T10:13:19Z');
  assert.ok(azureSas(old));assert.equal(sameResumeUrl(old,fresh),true);
  const identity={url:old,total,validator:'"same-file"'};
  assert.equal(sameFileIdentity(identity,{...identity,url:fresh}),true);
  for(const patch of [
    {validator:'"different"'},{total:total+1},{url:fresh.replace('/download.zip','/another.zip')},
    {url:fresh.replace('fixture.blob','other.blob')},{url:fresh+'&snapshot=other'},
    {url:fresh.replace('sp=r','sp=rw')}
  ])assert.equal(sameFileIdentity(identity,{...identity,...patch}),false);
  for(const validator of ['Wed, 02 Dec 2026 09:10:00 GMT','W/"same-file"',''])
    assert.equal(sameFileIdentity({...identity,validator},{...identity,url:fresh,validator}),false);
  assert.equal(sameResumeUrl('https://example.org/file?token=a','https://example.org/file?token=b'),false);
});

async function fixture(fetch,run){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-signed-'));
  const lookup=mock.method(dns,'lookup',async()=>[{address:'93.184.216.34',family:4}]);
  const task={logs:[],downloaded:0};
  const engine={update:(t,patch)=>Object.assign(t,patch),log:(t,line)=>t.logs.push(line)};
  const settings={networkMode:'system',allowLocalNetwork:false,timeout:5,retries:1,userAgent:'Nuvylen-test',
    systemSession:{resolveProxy:async()=> 'PROXY fixture:9',fetch}};
  try{await run({root,task,engine,settings,file:path.join(root,'input.bin'),run:{cancelled:false,abort:new AbortController()}});}
  finally{lookup.mock.restore();await fs.rm(root,{recursive:true,force:true});}
}
function rangeResponse(start,end,{delay=0,etag='"same-file"'}={}){
  let at=start,timer;
  const stream=new ReadableStream({
    start(controller){
      const send=()=>{const next=Math.min(end+1,at+256*1024);controller.enqueue(payload.subarray(at,next));at=next;
        if(at>end)controller.close();else timer=setTimeout(send,delay);};
      timer=setTimeout(send,delay);
    },
    cancel(){clearTimeout(timer);}
  });
  return new Response(stream,{status:206,headers:{'Content-Length':end-start+1,'Content-Range':`bytes ${start}-${end}/${total}`,ETag:etag}});
}

test('short-lived SAS uses admitted long ranges, completes after expiry and respects Chromium six-connection pool',async()=>{
  let expiresAt=0,accepted=0,rejected=0;const requests=[];
  await fixture(async(_url,options)=>{
    const match=new Headers(options.headers).get('range').match(/^bytes=(\d+)-(\d+)$/);
    const start=Number(match[1]),end=Number(match[2]);
    if(end===0)return rangeResponse(start,end);
    if(!expiresAt)expiresAt=Date.now()+120;
    if(Date.now()>=expiresAt){rejected++;return new Response('',{status:403,headers:{Date:'Wed, 02 Dec 2026 09:13:22 GMT'}});}
    accepted++;requests.push({start,end});
    return rangeResponse(start,end,{delay:20});
  },async f=>{
    assert.equal(await downloadFileRanges(f.engine,f.task,f.run,{total},{},f.settings,f.file,sas(),16,async()=>{}),true);
    assert.deepEqual(await fs.readFile(f.file),payload);
    assert.ok(Date.now()>expiresAt,'fixture must outlive link admission window');
    assert.ok(accepted<=6,`unexpected data requests: ${accepted}`);
    assert.equal(rejected,0);assert.equal(requests.reduce((n,r)=>n+r.end-r.start+1,0),total);
  });
});

test('scattered partial blocks fit the initial connection window and cache bridges do not inflate progress',async()=>{
  let expiresAt=0,requests=0,rejected=0,wire=0;
  await fixture(async(_url,options)=>{
    const [,a,b]=new Headers(options.headers).get('range').match(/^bytes=(\d+)-(\d+)$/);
    const start=Number(a),end=Number(b);
    if(end===0)return rangeResponse(start,end);
    if(!expiresAt)expiresAt=Date.now()+120;
    if(Date.now()>=expiresAt){rejected++;return new Response('',{status:403,headers:{Date:'Wed, 02 Dec 2026 09:13:22 GMT'}});}
    requests++;wire+=end-start+1;return rangeResponse(start,end,{delay:25});
  },async f=>{
    const dir=f.file+'.ranges';await fs.mkdir(dir);
    const offsets=Array.from({length:Math.ceil(total/block)},(_,i)=>Math.min(127+i,total-i*block));
    const cached=offsets.reduce((a,b)=>a+b,0);
    await fs.writeFile(path.join(dir,'manifest.json'),JSON.stringify({version:2,identity:JSON.stringify({url:sas(),total,validator:'"same-file"'}),chunkSize:block,done:[]}));
    for(let i=0;i<offsets.length;i++)await fs.writeFile(path.join(dir,`${i}.part`),payload.subarray(i*block,i*block+offsets[i]));
    const plan=planSignedRanges(offsets,block,total,6);
    assert.equal(plan.ranges.length,6);assert.ok(plan.bridgedBytes>0);
    assert.equal(await downloadFileRanges(f.engine,f.task,f.run,{total},{},f.settings,f.file,sas(),16,async()=>{}),true);
    assert.ok(Date.now()>expiresAt);assert.equal(rejected,0);assert.equal(requests,6);
    assert.equal(wire,total-cached+plan.bridgedBytes);
    assert.equal(f.task.downloaded,total);assert.deepEqual(await fs.readFile(f.file),payload);
  });
});

test('planning keeps large cached gaps and disjoint block ownership instead of redownloading large caches',()=>{
  const offsets=Array.from({length:100},(_,i)=>i%2?block:0);
  const plan=planSignedRanges(offsets,block,100*block,6);
  assert.equal(plan.bridgedBytes,0);assert.equal(plan.ranges.length,50);assert.equal(plan.waves,9);
  assert.equal(plan.missingBytes,50*block);
  for(let i=1;i<plan.ranges.length;i++)assert.ok(plan.ranges[i-1].last<plan.ranges[i].index);
  // A partial first block must not force a one-block request.
  const continuous=planSignedRanges([123,0,0,0],block,4*block,1);
  assert.deepEqual(continuous.ranges,[{index:0,last:3,start:123,end:4*block-1}]);
});

test('signed long response reconnects at committed bytes across a block boundary and records its socket cause',async()=>{
  const requested=[];let injected=false,committed=block+8193;
  await fixture(async(_url,options)=>{
    const [,a,b]=new Headers(options.headers).get('range').match(/^bytes=(\d+)-(\d+)$/);
    const start=Number(a),end=Number(b);
    if(end===0)return rangeResponse(start,end);
    requested.push({start,end});
    if(!injected){
      injected=true;let sent=false;
      return new Response(new ReadableStream({async pull(controller){
        if(!sent){sent=true;controller.enqueue(payload.subarray(start,committed));return;}
        await new Promise(resolve=>setTimeout(resolve,40));
        controller.error(new TypeError('terminated',{cause:Object.assign(new Error('secret URL ?sig=do-not-log'),{code:'UND_ERR_SOCKET'})}));
      }}),{status:206,headers:{'Content-Length':end-start+1,'Content-Range':`bytes ${start}-${end}/${total}`,ETag:'"same-file"'}});
    }
    return rangeResponse(start,end);
  },async f=>{
    assert.equal(await downloadFileRanges(f.engine,f.task,f.run,{total},{},f.settings,f.file,sas(),1,async()=>{}),true);
    assert.deepEqual(requested,[{start:0,end:total-1},{start:committed,end:total-1}]);
    assert.match(f.task.logs.join('\n'),/阶段=接收.*UND_ERR_SOCKET/);
    assert.doesNotMatch(f.task.logs.join('\n'),/do-not-log|secret URL/);
    assert.deepEqual(await fs.readFile(f.file),payload);
  });
});

test('transport diagnostics expose only bounded error codes, never credentials in messages',()=>{
  const error=Object.assign(new Error('https://private.example/?sig=secret'),{code:'ECONNRESET',
    cause:Object.assign(new Error('net::ERR_CONNECTION_CLOSED https://other/?token=secret'),{status:503})});
  assert.equal(transferFailureReason(error,true),'空闲超时 / ECONNRESET / ERR_CONNECTION_CLOSED / HTTP 503');
  assert.doesNotMatch(transferFailureReason(new Error('Cookie: secret')),/secret|Cookie/);
});

test('old small-block cache survives signature replacement and sends only missing bytes',async()=>{
  let wire=0;const ranges=[];
  await fixture(async(_url,options)=>{
    const match=new Headers(options.headers).get('range').match(/^bytes=(\d+)-(\d+)$/);
    const start=Number(match[1]),end=Number(match[2]);
    if(end>0){wire+=end-start+1;ranges.push({start,end});}
    return rangeResponse(start,end);
  },async f=>{
    const dir=f.file+'.ranges',partial=8193;await fs.mkdir(dir);
    await fs.writeFile(path.join(dir,'manifest.json'),JSON.stringify({version:2,identity:JSON.stringify({url:sas(),total,validator:'"same-file"'}),chunkSize:block,done:[0]}));
    await fs.writeFile(path.join(dir,'0.part'),payload.subarray(0,block));
    await fs.writeFile(path.join(dir,'1.part'),payload.subarray(block,block+partial));
    assert.equal(await downloadFileRanges(f.engine,f.task,f.run,{total},{},f.settings,f.file,sas('new','2026-12-02T10:13:19Z'),4,async()=>{}),true);
    assert.equal(wire,total-block-partial);
    assert.ok(ranges.some(r=>r.start===block+partial));assert.deepEqual(await fs.readFile(f.file),payload);
  });
});

test('a changed ETag after replacement cannot reuse the previous signature cache',async()=>{
  let wire=0;
  await fixture(async(_url,options)=>{
    const match=new Headers(options.headers).get('range').match(/^bytes=(\d+)-(\d+)$/);
    const start=Number(match[1]),end=Number(match[2]);if(end>0)wire+=end-start+1;
    return rangeResponse(start,end,{etag:'"new-file"'});
  },async f=>{
    const dir=f.file+'.ranges';await fs.mkdir(dir);
    await fs.writeFile(path.join(dir,'manifest.json'),JSON.stringify({version:2,identity:JSON.stringify({url:sas(),total,validator:'"same-file"'}),chunkSize:block,done:[0]}));
    await fs.writeFile(path.join(dir,'0.part'),Buffer.alloc(block,255));
    assert.equal(await downloadFileRanges(f.engine,f.task,f.run,{total},{},f.settings,f.file,sas('new'),4,async()=>{}),true);
    assert.equal(wire,total);assert.deepEqual(await fs.readFile(f.file),payload);
  });
});

test('expiry on a worker response preserves partial cache and reports replacement, without 403 retries',async()=>{
  let workers=0;
  await fixture(async(_url,options)=>{
    const range=new Headers(options.headers).get('range');
    if(range==='bytes=0-0')return rangeResponse(0,0);
    workers++;return new Response('',{status:403,headers:{Date:'Wed, 02 Dec 2026 09:13:22 GMT'}});
  },async f=>{
    const dir=f.file+'.ranges';await fs.mkdir(dir);
    await fs.writeFile(path.join(dir,'manifest.json'),JSON.stringify({version:2,identity:JSON.stringify({url:sas(),total,validator:'"same-file"'}),chunkSize:block,done:[0]}));
    await fs.writeFile(path.join(dir,'0.part'),payload.subarray(0,block));
    await assert.rejects(downloadFileRanges(f.engine,f.task,f.run,{total},{},f.settings,f.file,sas(),2,async()=>{}),
      error=>error.code==='SOURCE_LINK_EXPIRED');
    assert.deepEqual(await fs.readFile(path.join(dir,'0.part')),payload.subarray(0,block));
    assert.ok(workers<=2);assert.equal(f.task.downloaded,block);
  });
});

test('an expired new request does not abort other already admitted responses',async()=>{
  const requests=[];
  await fixture(async(_url,options)=>{
    const [,a,b]=new Headers(options.headers).get('range').match(/^bytes=(\d+)-(\d+)$/);
    const start=Number(a),end=Number(b);
    if(end===0)return rangeResponse(start,end);
    requests.push({start,end});
    if(start===0)return rangeResponse(start,end,{delay:2});
    return new Response('',{status:403,headers:{Date:'Wed, 02 Dec 2026 09:13:22 GMT'}});
  },async f=>{
    await assert.rejects(downloadFileRanges(f.engine,f.task,f.run,{total},{},f.settings,f.file,sas(),2,async()=>{}),
      error=>error.code==='SOURCE_LINK_EXPIRED');
    const admitted=requests.find(r=>r.start===0);
    assert.equal(requests.length,2);assert.equal(f.task.downloaded,admitted.end+1);
    for(let i=0;i<(admitted.end+1)/block;i++)
      assert.deepEqual(await fs.readFile(path.join(f.file+'.ranges',`${i}.part`)),payload.subarray(i*block,(i+1)*block));
    assert.match(f.task.logs.join('\n'),/已获准的数据流继续接收/);
  });
});

test('single-stream cache resumes across verified signature rotation and classifies transfer-time expiry',async()=>{
  let requested;
  await fixture(async(_url,options)=>{
    requested=new Headers(options.headers).get('range');
    return rangeResponse(block,total-1);
  },async f=>{
    const old=sas(),fresh=sas('fresh');const engine=new DownloadEngine({settings:f.settings,tasks:[],saveTask(){}},{});
    await fs.writeFile(f.file+'.part',payload.subarray(0,block));
    await fs.writeFile(f.file+'.json',JSON.stringify({url:old,validator:'"same-file"',total}));
    await engine.downloadFileStream(f.task,f.run,{total},{},f.settings,f.file,fresh,async()=>{});
    assert.equal(requested,`bytes=${block}-`);assert.deepEqual(await fs.readFile(f.file),payload);
  });
  await fixture(async()=>new Response('',{status:403,headers:{Date:'Wed, 02 Dec 2026 09:13:22 GMT'}}),async f=>{
    const engine=new DownloadEngine({settings:f.settings,tasks:[],saveTask(){}},{});
    await assert.rejects(engine.downloadFileStream(f.task,f.run,{total},{},f.settings,f.file,sas(),async()=>{}),
      error=>error.code==='SOURCE_LINK_EXPIRED');
  });
});

test('actual replace-link flow accepts a file cache, preserves its task and resumes only missing bytes',async()=>{
  let wire=0;
  await fixture(async(_url,options)=>{
    const range=new Headers(options.headers).get('range');
    if(!range)return new Response(payload,{headers:{'Content-Length':total,ETag:'"same-file"','Content-Type':'application/zip'}});
    const match=range.match(/^bytes=(\d+)-(\d+)$/),start=Number(match[1]),end=Number(match[2]);
    if(end>0)wire+=end-start+1;
    return rangeResponse(start,end);
  },async f=>{
    const store=new Store(path.join(f.root,'state'),defaults(f.root));
    store.saveSettings({...store.settings,networkMode:'system',allowLocalNetwork:false,threads:4,cleanup:true});
    const engine=new DownloadEngine(store,{},()=>({}),f.settings.systemSession);
    try{
      const task=store.add({url:sas(),title:'download-cache',userNamed:false});
      Object.assign(task,{kind:'file',resumeIdentity:true,status:'failed',total,downloaded:block,error:'服务器拒绝访问（403）。'});
      store.saveTask(task);
      const dir=path.join(ownedWorkDir(task.cacheRoot,task.id),'source/input.bin.ranges');
      await fs.mkdir(dir,{recursive:true});
      await fs.writeFile(path.join(dir,'manifest.json'),JSON.stringify({version:2,identity:JSON.stringify({url:sas(),total,validator:'"same-file"'}),chunkSize:block,done:[0]}));
      await fs.writeFile(path.join(dir,'0.part'),payload.subarray(0,block));
      await engine.replaceLink(task,sas('fresh'));
      await engine.running.get(task.id).done;
      assert.equal(task.status,'completed',task.error);
      assert.equal(store.tasks.length,1);assert.equal(wire,total-block);
      assert.deepEqual(await fs.readFile(task.outputPath),payload);
    }finally{await engine.shutdown();store.close();}
  });
});

test('replace-link rejects a different file before mutating task or deleting cache',async()=>{
  await fixture(async()=>new Response(payload,{headers:{'Content-Length':total,ETag:'"different-file"','Content-Type':'application/zip'}}),async f=>{
    const store=new Store(path.join(f.root,'state'),defaults(f.root));
    store.saveSettings({...store.settings,networkMode:'system',allowLocalNetwork:false});
    const engine=new DownloadEngine(store,{},()=>({}),f.settings.systemSession);
    try{
      const task=store.add({url:sas(),title:'download-cache'});
      Object.assign(task,{kind:'file',resumeIdentity:true,status:'failed',total,downloaded:block});
      const dir=path.join(ownedWorkDir(task.cacheRoot,task.id),'source/input.bin.ranges');
      await fs.mkdir(dir,{recursive:true});
      await fs.writeFile(path.join(dir,'manifest.json'),JSON.stringify({version:2,identity:JSON.stringify({url:sas(),total,validator:'"same-file"'}),chunkSize:block,done:[0]}));
      await fs.writeFile(path.join(dir,'0.part'),payload.subarray(0,block));
      await assert.rejects(engine.replaceLink(task,sas('fresh')),/同一文件/);
      assert.equal(task.url,sas());assert.equal(task.status,'failed');assert.equal(engine.running.size,0);
      assert.deepEqual(await fs.readFile(path.join(dir,'0.part')),payload.subarray(0,block));
    }finally{await engine.shutdown();store.close();}
  });
});
