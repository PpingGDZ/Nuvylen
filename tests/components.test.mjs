import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {Components} from '../electron/components.mjs';
const hash=data=>createHash('sha256').update(data).digest('hex');
async function fixture(names=['first.exe','second.dll']){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-component-validation-'));
 const files=[],payloads=new Map();
 for(const name of names){
  const data=Buffer.from(`exact ${name}`),packed=gzipSync(data);
  files.push({name,size:data.length,sha256:hash(data),packedSize:packed.length,packedSha256:hash(packed)});payloads.set(name,packed);
 }
 const catalog={version:'123456789abc',files};
 const manager=new Components(path.join(root,'base'),path.join(root,'recovery'),path.join(root,'user/components'),catalog,{githubRepository:'example/nuvylen',releaseTag:'components-123456789abc'});
 return {root,files,payloads,catalog,manager};
}
const componentName=url=>path.basename(new URL(url).pathname).replace(/^Nuvylen-components-123456789abc-/,'').replace(/\.gz$/,'');
test('component installs use pinned assets without a REST quota and preserve verified downloads for retry',async()=>{
 const f=await fixture();let fail=true,firstRequests=0;const requests=[];
 const session={async fetch(url){
  requests.push(url);
  const name=componentName(url);
  if(name==='first.exe')firstRequests++;
  if(name==='second.dll'&&fail)return new Response('temporary error',{status:503});
  return new Response(f.payloads.get(name));
 }};
 try{
  await assert.rejects(f.manager.repair(session),/503/);
  await assert.rejects(fs.access(f.manager.installed),{code:'ENOENT'});
  fail=false;
  assert.equal((await f.manager.repair(session)).complete,true);
  assert.equal(firstRequests,1,'successful components must not be downloaded again');
  assert.ok(requests.every(url=>url.startsWith('https://github.com/example/nuvylen/releases/download/components-123456789abc/Nuvylen-components-123456789abc-')));
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});
test('oversized compressed content is stopped before it can be installed',async()=>{
 const f=await fixture();
 try{
  await assert.rejects(f.manager.repair({async fetch(url){
   return new Response(Buffer.alloc(1024));
  }}),/超过清单限定大小/);
  await assert.rejects(fs.access(f.manager.installed),{code:'ENOENT'});
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});
test('decompression limits stop expansion beyond the reviewed size without replacing installed files',async()=>{
 const f=await fixture();
 try{
  const huge=gzipSync(Buffer.alloc(1024*1024,1)),item=f.files[0];
  item.packedSize=huge.length;item.packedSha256=hash(huge);
  await fs.mkdir(f.manager.recovery,{recursive:true});
  await fs.writeFile(path.join(f.manager.recovery,item.name+'.gz'),huge);
  await fs.writeFile(path.join(f.manager.recovery,f.files[1].name+'.gz'),f.payloads.get(f.files[1].name));
  await assert.rejects(f.manager.repair(),/超过清单限定大小/);
  await assert.rejects(fs.access(f.manager.installed),{code:'ENOENT'});
  assert.deepEqual((await fs.readdir(path.dirname(f.manager.installed))).filter(name=>name.startsWith('components-stage-')),[]);
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});
test('component catalogs reject unsafe paths and downloads reject untrusted redirects',async()=>{
 const f=await fixture();
 try{
  assert.throws(()=>new Components('base','pack','installed',{...f.catalog,version:'..'}),/清单无效/);
  assert.throws(()=>new Components('base','pack','installed',{...f.catalog,files:[{...f.files[0],name:'../other.exe'}]}),/清单无效/);
  await assert.rejects(f.manager.repair({fetch:async()=>{
   const response=new Response('untrusted');
   Object.defineProperty(response,'url',{value:'https://example.invalid/other.exe.gz'});
   return response;
  }}),/安全检查/);
  await assert.rejects(fs.access(f.manager.installed),{code:'ENOENT'});
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});
test('unpublished or denied components stop promptly with actionable errors and allow another attempt',async()=>{
 for(const status of [400,401,403,404,410,429]){
  const f=await fixture();let count=0;
  try{
   const pending=f.manager.repair({fetch:async()=>{count++;return new Response('unavailable',{status});}});
   assert.equal(f.manager.repairing,pending);
   assert.equal(f.manager.repair({fetch:()=>assert.fail('double install')}),pending);
   await assert.rejects(pending,status===404||status===410?/尚未公开/:new RegExp(`HTTP ${status}`));
   assert.equal(count,f.files.length,`HTTP ${status} permits one request per active component and no retry`);
   assert.equal(f.manager.repairing,null);
   assert.equal((await f.manager.status()).complete,false);
   const result=await f.manager.repair({fetch:async url=>new Response(f.payloads.get(componentName(url)))});
   assert.equal(result.complete,true,'retry after release becomes available must work');
  }finally{await fs.rm(f.root,{recursive:true,force:true});}
 }
});
test('component concurrency is bounded and a slot includes the complete response body',async()=>{
 const f=await fixture(Array.from({length:7},(_,i)=>`file-${i}.dll`));
 const releases=[];let active=0,maximum=0,requests=0;
 const session={async fetch(url){
  requests++;active++;maximum=Math.max(maximum,active);
  const payload=f.payloads.get(componentName(url));
  return new Response(new ReadableStream({start(controller){
   releases.push(()=>{active--;controller.enqueue(payload);controller.close();});
  }}));
 }};
 const waitFor=async predicate=>{
  const deadline=Date.now()+3000;
  while(!predicate()){assert.ok(Date.now()<deadline,'component workers did not progress');await new Promise(r=>setTimeout(r,5));}
 };
 try{
  const pending=f.manager.repair(session);
  await waitFor(()=>requests===3);
  await new Promise(r=>setTimeout(r,25));
  assert.equal(requests,3,'headers alone must not release download slots');
  await assert.rejects(fs.access(f.manager.installed),{code:'ENOENT'});
  for(let count=0;count<f.files.length;count++){
   await waitFor(()=>releases.length>0);releases.shift()();
  }
  assert.equal((await pending).complete,true);
  assert.equal(requests,7);assert.equal(maximum,3);
 }finally{for(const release of releases)release();await fs.rm(f.root,{recursive:true,force:true});}
});
test('interrupted component bodies retain their prefix across a new manager and resume with Range',async()=>{
 const f=await fixture(['first.exe']),item=f.files[0],payload=f.payloads.get(item.name);
 const prefix=payload.subarray(0,9);let requests=0;
 const partial=path.join(f.root,'user/component-downloads',f.catalog.version,item.name+'.gz.partial');
 try{
  await assert.rejects(f.manager.repair({async fetch(){
   requests++;
   return requests===1?new Response(prefix):new Response('stop',{status:403});
  }}),/HTTP 403/);
  assert.deepEqual(await fs.readFile(partial),prefix);
  await assert.rejects(fs.access(f.manager.installed),{code:'ENOENT'});
  const next=new Components(f.manager.base,f.manager.recovery,f.manager.installed,f.catalog,{githubRepository:'example/nuvylen',releaseTag:'components-123456789abc'});
  assert.equal((await next.repair({async fetch(_url,options){
   assert.equal(options.headers.Range,'bytes=9-');
   return new Response(payload.subarray(9),{status:206,headers:{
    'Content-Range':`bytes 9-${payload.length-1}/${payload.length}`,
    'Content-Length':String(payload.length-9),
   }});
  }})).complete,true);
  assert.equal(await fs.readFile(path.join(next.installed,item.name),'utf8'),`exact ${item.name}`);
  await assert.rejects(fs.access(partial),{code:'ENOENT'});
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});
test('Range ignored with HTTP 200 replaces a saved prefix instead of appending',async()=>{
 const f=await fixture(['first.exe']),item=f.files[0],payload=f.payloads.get(item.name);
 const target=path.join(f.root,'first.gz');
 try{
  await fs.writeFile(target+'.partial',payload.subarray(0,9));
  let requests=0;
  await f.manager.downloadPacked(f.manager.releaseAssets().get(item.name),target,item,{async fetch(_url,options){
   requests++;assert.equal(options.headers.Range,'bytes=9-');
   return new Response(payload,{headers:{'Content-Length':String(payload.length)}});
  }},()=>{},new AbortController().signal);
  assert.equal(requests,1);assert.deepEqual(await fs.readFile(target),payload);
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});
test('malformed ranges, corrupt prefixes and HTTP 416 cannot produce a corrupt installed component',async()=>{
 for(const scenario of ['wrong-range','corrupt-prefix','range-416']){
  const f=await fixture(['first.exe']),item=f.files[0],payload=f.payloads.get(item.name);
  const target=path.join(f.root,'first.gz');let requests=0;
  try{
   await fs.writeFile(target+'.partial',scenario==='corrupt-prefix'?Buffer.alloc(9,7):payload.subarray(0,9));
   await f.manager.downloadPacked(f.manager.releaseAssets().get(item.name),target,item,{async fetch(_url,options){
    requests++;
    if(requests===1){
     assert.equal(options.headers.Range,'bytes=9-');
     if(scenario==='range-416')return new Response(null,{status:416});
     return new Response(payload.subarray(9),{status:206,headers:{
      'Content-Range':`bytes ${scenario==='wrong-range'?8:9}-${payload.length-1}/${payload.length}`,
     }});
    }
    assert.equal(options.headers.Range,undefined,'unsafe prefix must be discarded before retry');
    return new Response(payload);
   }},()=>{},new AbortController().signal);
   assert.equal(requests,2);assert.deepEqual(await fs.readFile(target),payload);
  }finally{await fs.rm(f.root,{recursive:true,force:true});}
 }
});
test('cancelling all workers retains flushed partial data and leaves no enabled or staged components',async()=>{
 const f=await fixture(['first.exe','second.dll','third.dll','fourth.dll']);
 let starts=0,cancelled=0;
 const partial=path.join(f.root,'user/component-downloads',f.catalog.version,'first.exe.gz.partial');
 const session={async fetch(url){
  starts++;
  return new Response(new ReadableStream({
   start(controller){controller.enqueue(f.payloads.get(componentName(url)).subarray(0,9));},
   cancel(){cancelled++;},
  }));
 }};
 try{
  const pending=f.manager.repair(session);
  const rejected=assert.rejects(pending,/取消/);
  const deadline=Date.now()+3000;
  while(await fs.stat(partial).then(s=>s.size).catch(()=>0)!==9){
   assert.ok(Date.now()<deadline,'partial data did not reach disk');await new Promise(r=>setTimeout(r,5));
  }
  f.manager.cancel();await rejected;
  assert.equal(starts,3);assert.equal(cancelled,3);
  assert.equal((await fs.readFile(partial)).length,9);
  await assert.rejects(fs.access(f.manager.installed),{code:'ENOENT'});
  assert.deepEqual((await fs.readdir(path.dirname(f.manager.installed))).filter(n=>n.startsWith('components-stage-')),[]);
  assert.equal((await f.manager.repair({fetch:async url=>new Response(f.payloads.get(componentName(url)))})).complete,true);
 }finally{f.manager.cancel();await fs.rm(f.root,{recursive:true,force:true});}
});
test('an explicitly selected local folder never silently falls back to the internet',async()=>{
 const f=await fixture();const folder=path.join(f.root,'empty');
 try{
  await fs.mkdir(folder);
  const session={fetch:()=>assert.fail('local install must stay local')};
  await assert.rejects(f.manager.repair(session,()=>{},{recovery:folder}),/完整解压/);
  for(const item of f.files)await fs.writeFile(path.join(folder,`Nuvylen-components-${f.catalog.version}-${item.name}.gz`),f.payloads.get(item.name));
  assert.equal((await f.manager.repair(session,()=>{},{recovery:folder})).complete,true);
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});
test('healthy bundled components work offline despite incomplete user components and an interrupted download cache',async()=>{
 const f=await fixture(),prefix=Buffer.from('partial');
 try{
  await fs.mkdir(f.manager.base,{recursive:true});
  await fs.mkdir(f.manager.installed,{recursive:true});
  for(const item of f.files)await fs.writeFile(path.join(f.manager.base,item.name),`exact ${item.name}`);
  await fs.writeFile(path.join(f.manager.installed,'.nuvylen-components.json'),JSON.stringify({version:f.catalog.version}));
  await fs.writeFile(path.join(f.manager.installed,f.files[0].name),'broken');
  const cache=path.join(f.root,'user/component-downloads',f.catalog.version);
  await fs.mkdir(cache,{recursive:true});
  const partial=path.join(cache,f.files[0].name+'.gz.partial');await fs.writeFile(partial,prefix);
  const upgraded=new Components(f.manager.base,f.manager.recovery,f.manager.installed,f.catalog);
  assert.equal(upgraded.directory,f.manager.installed);
  assert.equal((await upgraded.status()).complete,true);
  assert.equal(upgraded.directory,f.manager.base);
  assert.equal((await upgraded.repair({fetch:()=>assert.fail('bundled first run must stay offline')})).complete,true);
  assert.deepEqual(await fs.readFile(partial),prefix,'switching to bundled files must preserve existing cache');
  assert.equal(await fs.readFile(path.join(f.manager.installed,f.files[0].name),'utf8'),'broken');
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});
test('incomplete bundled files fall back only to a fully verified user-installed set',async()=>{
 const f=await fixture();
 try{
  await fs.mkdir(f.manager.installed,{recursive:true});
  for(const item of f.files)await fs.writeFile(path.join(f.manager.installed,item.name),`exact ${item.name}`);
  assert.equal((await f.manager.status()).complete,true);
  assert.equal(f.manager.directory,f.manager.installed);
  await fs.writeFile(path.join(f.manager.installed,f.files[0].name),'corrupt');
  assert.equal((await f.manager.status()).complete,false);
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});
