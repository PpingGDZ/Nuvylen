import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {gzipSync} from 'node:zlib';
import {inspectSource,resourceFetchRedirects} from '../electron/network.mjs';
import {Store,defaults,ownedWorkDir} from '../electron/core.mjs';
import {DownloadEngine} from '../electron/engine.mjs';

const mp4=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(9000,17)]);
const file='https://files.example.test/clip.mp4';
const hls='#EXTM3U\n#EXTINF:2,\n1.ts\n#EXT-X-ENDLIST\n';
const wrap=u=>'https://media.mkei.cc/mp4/v3/68685393350eebd84eb2/'+Buffer.from(JSON.stringify({v:3,u})).toString('base64url');
const config=fetch=>({...defaults(os.tmpdir()),networkMode:'system',retries:2,systemSession:{fetch,resolveProxy:async()=> 'PROXY fixture:9'}});
async function publicNetwork(run){
 const lookup=mock.method(dns,'lookup',async()=>[{address:'93.184.216.34',family:4}]);
 try{return await run();}finally{lookup.mock.restore();}
}

test('inspection retries temporary server failures and obeys short Retry-After',()=>publicNetwork(async()=>{
 let calls=0;const events=[],started=Date.now();
 const settings=config(async()=>++calls<3?new Response('busy',{status:503,headers:{'Retry-After':'0.02'}}):new Response(mp4,{headers:{'Content-Type':'video/mp4'}}));
 settings.onInspectEvent=event=>events.push(event);
 assert.equal((await inspectSource(file,settings)).extension,'mp4');
 assert.equal(calls,3);assert.equal(events.length,2);assert.ok(Date.now()-started>=35);
}));

test('authentication, missing resources and certificate errors are not blindly retried',()=>publicNetwork(async()=>{
 for(const status of [401,403,404,410]){
  let calls=0;
  await assert.rejects(inspectSource(file,config(async()=>{calls++;return new Response('rejected',{status});})),error=>error.status===status);
  assert.equal(calls,1);
 }
 let calls=0;
 await assert.rejects(inspectSource(file,config(async()=>{calls++;throw new TypeError('fetch failed',{cause:{code:'CERT_HAS_EXPIRED'}});})),/fetch failed/);
 assert.equal(calls,1);
}));

test('expired Azure artifact signatures use server time and explain link replacement without retrying',()=>publicNetwork(async()=>{
 const url='https://fixture.blob.core.windows.net/download.zip?sv=2025-11-05&sig=fixture&se=2026-12-02T08%3A16%3A27Z';
 for(const [serverTime,expired]of [['Wed, 02 Dec 2026 08:18:00 GMT',true],['Wed, 02 Dec 2026 08:10:00 GMT',false],['invalid',false]]){
  let calls=0;
  const settings=config(async()=>{calls++;return new Response('denied',{status:403,headers:{Date:serverTime}});});
  await assert.rejects(inspectSource(url,settings),error=>error.status===403&&(expired?error.code==='SOURCE_LINK_EXPIRED'&&/替换链接并继续/.test(error.message):!error.code));
  assert.equal(calls,1);
 }
}));

test('temporary HTTP states share a bounded retry policy and respect disabled retries',()=>publicNetwork(async()=>{
 for(const status of [408,425,429,500,502,503,504]){
  let calls=0;
  const settings=config(async()=>++calls<3?new Response('temporary',{status,headers:{'Retry-After':'0'}}):new Response(mp4));
  assert.equal((await inspectSource(file,settings)).mp4Verified,true);assert.equal(calls,3);
 }
 for(const [retries,expected]of [[0,1],[20,3]]){
  let calls=0;const settings={...config(async()=>{calls++;return new Response('temporary',{status:503,headers:{'Retry-After':'0'}});}),retries};
  await assert.rejects(inspectSource(file,settings),error=>error.status===503);assert.equal(calls,expected);
 }
}));

test('rate limits with a long wait produce an actionable error without hammering the site',()=>publicNetwork(async()=>{
 let calls=0;
 await assert.rejects(inspectSource(file,config(async()=>{calls++;return new Response('busy',{status:429,headers:{'Retry-After':'120'}});})),/HTTP 429.*120 秒/);
 assert.equal(calls,1);
}));

test('cancellation during retry backoff prevents all further requests',()=>publicNetwork(async()=>{
 let calls=0;const controller=new AbortController();
 const settings=config(async()=>{calls++;return new Response('busy',{status:503,headers:{'Retry-After':'2'}});});
 settings.onInspectEvent=()=>controller.abort(new Error('user paused'));
 await assert.rejects(inspectSource(file,settings,{},controller.signal),/user paused/);assert.equal(calls,1);
}));

test('a reset while reading the initial response is retried before failing the source',()=>publicNetwork(async()=>{
 let calls=0;
 const settings=config(async()=>++calls===1?new Response(new ReadableStream({start(controller){controller.error(new TypeError('body reset',{cause:{code:'ECONNRESET'}}));}})):new Response(mp4));
 assert.equal((await inspectSource(file,settings)).mp4Verified,true);assert.equal(calls,2);
}));

test('inspection recovers from a stalled response body within its bounded retry policy',()=>publicNetwork(async()=>{
 let calls=0;
 const settings={...config(async(url,options)=>{
  if(++calls>1)return new Response(mp4);
  let streamController;
  const aborted=()=>streamController.error(options.signal.reason);
  return new Response(new ReadableStream({start(controller){streamController=controller;controller.enqueue(Buffer.from('partial'));options.signal.addEventListener('abort',aborted,{once:true});},cancel(){options.signal.removeEventListener('abort',aborted);}}));
 }),timeout:1,retries:1};
 assert.equal((await inspectSource(file,settings)).mp4Verified,true);assert.equal(calls,2);
}));

test('inspection and transfer strip credentials at cross-origin redirects and retain Range',()=>publicNetwork(async()=>{
 const calls=[],target='https://cdn.example.test/clip.mp4?sig=a%2Bb%2Fc&x=1&x=2';
 const settings=config(async(url,options)=>{calls.push({url,headers:new Headers(options.headers)});return url===file?new Response(null,{status:302,headers:{Location:target}}):new Response(mp4);});
 const credentials={cOoKiE:'private',AUTHORIZATION:'Bearer private','Proxy-Authorization':'private','X-Private-Token':'private',Range:'bytes=0-8191'};
 const info=await inspectSource(file,settings,credentials);
 assert.equal(info.url,target);assert.equal(info.sourceHeaders.authorization,undefined);assert.equal(info.sourceHeaders.cookie,undefined);
 const opened=await resourceFetchRedirects(file,settings,{headers:credentials});await opened.response.body.cancel();
 assert.equal(calls.length,4);
 for(const call of [calls[0],calls[2]])assert.equal(call.headers.get('cookie'),'private');
 for(const call of [calls[1],calls[3]]){
  assert.equal(call.url,target);assert.equal(call.headers.get('range'),'bytes=0-8191');
  for(const name of ['cookie','authorization','proxy-authorization','x-private-token'])assert.equal(call.headers.has(name),false);
 }
}));

test('HTTPS downgrade is rejected before credentials can reach an unencrypted target',()=>publicNetwork(async()=>{
 let calls=0;
 const settings=config(async()=>{calls++;return new Response(null,{status:302,headers:{Location:'http://cdn.example.test/clip.mp4'}});});
 await assert.rejects(inspectSource(file,settings,{Cookie:'fixture'}),/未加密连接/);
 assert.equal(calls,1);
}));

test('same-origin signed redirects retain authentication and exact query strings',()=>publicNetwork(async()=>{
 const target='https://files.example.test/signed.mp4?token=a%2Fb%2B%3D&x=2&x=1';let cookie;
 const settings=config(async(url,options)=>{if(url===file)return new Response(null,{status:307,headers:{Location:target}});assert.equal(url,target);cookie=new Headers(options.headers).get('cookie');return new Response(mp4);});
 assert.equal((await inspectSource(file,settings,{cookie:'session=fixture'})).url,target);assert.equal(cookie,'session=fixture');
}));

test('redirect loops, missing locations and redirects to private networks fail before unsafe requests',()=>publicNetwork(async()=>{
 for(const location of [file,'https://127.0.0.1/private.mp4',null]){
  let calls=0;const settings=config(async()=>{calls++;return new Response(null,{status:302,headers:location?{Location:location}:{}});});
  await assert.rejects(inspectSource(file,settings),/循环重定向|局域网|缺少目标/);assert.equal(calls,1);
 }
}));

test('case-insensitive credentials on a cross-site HLS segment are still blocked',()=>publicNetwork(async()=>{
 const settings=config(async()=>new Response(hls.replace('1.ts','https://other.example.test/1.ts')));
 await assert.rejects(inspectSource('https://files.example.test/index.m3u8',settings,{cOoKiE:'private'}),/跨站资源/);
}));

test('an extensionless HLS list with wrong MIME is read past the initial 8 KiB',()=>publicNetwork(async()=>{
 const playlist='#EXTM3U\n'+Array.from({length:1400},(_,i)=>`#EXTINF:2,\n${i}.ts\n`).join('')+'#EXT-X-ENDLIST\n';
 const data=Buffer.from(playlist);
 const settings=config(async()=>new Response(new ReadableStream({start(controller){for(let i=0;i<data.length;i+=1000)controller.enqueue(data.subarray(i,i+1000));controller.close();}}),{headers:{'Content-Type':'application/octet-stream'}}));
 const info=await inspectSource('https://files.example.test/resource?sig=fixture',settings);
 assert.equal(info.kind,'hls');assert.equal(info.duration,2800);
}));

test('mislabelled binary media is recognized while legitimate audio, JSON and HTML files keep their formats',()=>publicNetwork(async()=>{
 for(const [url,body,mime,extension]of [
  [file,mp4,'text/html','mp4'],
  ['https://files.example.test/index.m3u8',mp4,'application/octet-stream','mp4'],
  ['https://files.example.test/song.m4a',mp4,'audio/mp4','m4a'],
  ['https://files.example.test/data.json','{"status":"ok"}','application/json','json'],
  ['https://files.example.test/manual.html','<!doctype html><html>Manual</html>','text/html','html'],
  ['https://files.example.test/archive.zip',Buffer.from([80,75,3,4,0,0,0,0]),'text/html','zip'],
  [file,Buffer.alloc(9000,91),'application/octet-stream','mp4']
 ]){
  const info=await inspectSource(url,config(async()=>new Response(body,{headers:{'Content-Type':mime}})));
  assert.equal(info.kind,'file');assert.equal(info.extension,extension);
 }
}));

test('HTTP-200 JSON, XML and HTML error documents cannot masquerade as binary downloads',()=>publicNetwork(async()=>{
 for(const body of ['{"error":"expired"}','<Error><Code>AccessDenied</Code></Error>','<!doctype html><html>Sign in</html>','Forbidden']){
  for(const name of ['clip.mp4','index.m3u8','setup.exe','archive.zip'])await assert.rejects(inspectSource('https://files.example.test/'+name,config(async()=>new Response(body,{headers:{'Content-Type':'application/octet-stream'}}))),/网页或错误信息/);
 }
}));

test('empty binary resources and malformed manifests are rejected while empty text remains downloadable',()=>publicNetwork(async()=>{
 for(const url of [file,'https://files.example.test/index.m3u8'])await assert.rejects(inspectSource(url,config(async()=>new Response(''))),/空内容/);
 await assert.rejects(inspectSource('https://files.example.test/index.m3u8',config(async()=>new Response('not a playlist'))),/不是有效播放清单/);
 assert.equal((await inspectSource('https://files.example.test/empty.txt',config(async()=>new Response('')))).extension,'txt');
}));

test('known envelopes recover from unavailable or HTML-200 entrances and skip fake MP4 mirrors',()=>publicNetwork(async()=>{
 const fake='https://fake.example.test/file.mp4',original=wrap([fake,file]);
 for(const status of [403,404,410,200]){
  const calls=[],settings=config(async url=>{calls.push(url);if(url===original)return new Response(status===200?'<html>unavailable</html>':'missing',{status,headers:{'Content-Type':'text/html'}});return new Response(url===fake?'not an MP4':mp4,{headers:{'Content-Type':'video/mp4'}});});
  const info=await inspectSource(original,settings);assert.equal(info.downloadUrl,file);assert.deepEqual(calls,[original,fake,file]);
 }
}));

test('mirror diagnostics describe attempts without storing signed URLs',()=>publicNetwork(async()=>{
 const events=[],settings=config(async url=>new Response('denied',{status:url.includes('media.mkei.cc')?403:404}));
 settings.onInspectEvent=event=>events.push(event);
 await assert.rejects(inspectSource(wrap(['https://mirror.example.test/a.mp4?token=private']),settings),error=>/节点结果：mirror.example.test: HTTP 404/.test(error.message)&&!error.message.includes('private'));
 assert.ok(events.length);assert.ok(events.every(event=>!event.includes('private')));
}));

test('a file that becomes an HTTP-200 error after inspection never publishes or poisons the next retry',()=>publicNetwork(async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-error-response-'));
 const store=new Store(path.join(root,'state'),defaults(root));store.saveSettings({...store.settings,networkMode:'system',threads:1,retries:0,notifications:false});
 let requests=0,good=false;
 const session={resolveProxy:async()=> 'PROXY fixture:9',async fetch(){requests++;return new Response(good||requests===1?mp4:'{"error":"signature expired"}',{headers:{'Content-Type':'video/mp4'}});}};
 const engine=new DownloadEngine(store,{},()=>({}),session);
 const finish=async task=>{const end=Date.now()+5000;while((!['completed','failed'].includes(task.status)||engine.running.has(task.id))&&Date.now()<end)await new Promise(resolve=>setTimeout(resolve,20));};
 try{
  const task=store.add({url:file});engine.schedule();await finish(task);
  assert.equal(task.status,'failed');assert.match(task.error,/网页或错误信息/);
  assert.deepEqual(await fs.readdir(task.saveDir),[]);
  await assert.rejects(fs.access(path.join(ownedWorkDir(task.cacheRoot,task.id),'source','input.bin')));
  good=true;engine.queue(task);engine.schedule();await finish(task);
  assert.equal(task.status,'completed',task.error);assert.deepEqual(await fs.readFile(task.outputPath),mp4);
 }finally{await engine.shutdown();store.close();await fs.rm(root,{recursive:true,force:true});}
}));

test('HLS execution uses final-origin headers rather than reintroducing redirected credentials',()=>publicNetwork(async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-hls-redirect-'));
 const original='https://files.example.test/protected.m3u8',target='https://cdn.example.test/index.m3u8';
 const store=new Store(path.join(root,'state'),defaults(root));store.saveSettings({...store.settings,networkMode:'system',notifications:false});
 const session={resolveProxy:async()=> 'PROXY fixture:9',async fetch(url,options){
  const headers=new Headers(options.headers);
  if(url===original){assert.equal(headers.get('authorization'),'Bearer private');return new Response(null,{status:302,headers:{Location:target}});}
  assert.equal(url,target);assert.equal(headers.has('authorization'),false);return new Response(hls);
 }};
 const engine=new DownloadEngine(store,{re:process.execPath,ffmpeg:process.execPath,ffprobe:process.execPath},()=>({Authorization:'Bearer private',Cookie:'private'}),session);
 let args,nativeEnvironment;
 engine.command=async(_binary,values,run)=>{args=values;nativeEnvironment=run.nativeEnvironment;throw new Error('fixture stopped after inspecting command');};
 try{
  const task=store.add({url:original,secret:'fixture'});engine.schedule();
  const deadline=Date.now()+5000;while(engine.running.has(task.id)&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(task.status,'failed');assert.equal(args[0],'https://nuvylen.invalid/');
  assert.equal(args.includes('-H'),false);assert.equal(args.includes(target),false);
  assert.equal(nativeEnvironment.NUVYLEN_REQUEST_INPUT,target);
  assert.equal(nativeEnvironment.NUVYLEN_REQUEST_ORIGIN,new URL(target).origin);
  assert.equal(nativeEnvironment.DOTNET_BUNDLE_EXTRACT_BASE_DIR,path.join(store.dir,'engine-runtime'));
  const outbound=new Headers(JSON.parse(nativeEnvironment.NUVYLEN_REQUEST_HEADERS));
  assert.ok(outbound.has('user-agent'));
  for(const name of ['cookie','authorization','proxy-authorization'])assert.equal(outbound.has(name),false);
 }finally{await engine.shutdown();store.close();await fs.rm(root,{recursive:true,force:true});}
}));

test('HTTP compression uses decoded file length and safely declines encoded byte ranges',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-gzip-response-'));
 const payload=Buffer.alloc(5*1024*1024+19,37),compressed=gzipSync(payload);
 let requests=0,identityFirst=false;
 const server=http.createServer((req,res)=>{
  requests++;
  if(identityFirst&&requests===1){res.writeHead(200,{'Content-Length':payload.length,ETag:'"gzip-v1"'});return res.end(payload);}
  const ranged=Boolean(req.headers.range);
  res.writeHead(ranged?206:200,{'Content-Type':'application/zip','Content-Encoding':'gzip','Content-Length':compressed.length,ETag:'"gzip-v1"',...(ranged?{'Content-Range':`bytes 0-0/${payload.length}`}:{})});res.end(compressed);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url=`http://127.0.0.1:${server.address().port}/archive.zip`;
 try{
  for(const mode of [false,true]){
   identityFirst=mode;requests=0;
   const store=new Store(path.join(root,'state-'+mode),{...defaults(path.join(root,String(mode))),networkMode:'direct'});
   store.saveSettings({...store.settings,allowLocalNetwork:true,threads:4,retries:0,notifications:false});
   const engine=new DownloadEngine(store,{});
   try{
    const task=store.add({url});engine.schedule();
    const deadline=Date.now()+8000;while(engine.running.has(task.id)&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20));
    assert.equal(task.status,'completed',task.error);assert.equal(task.total,payload.length);assert.deepEqual(await fs.readFile(task.outputPath),payload);
    assert.equal(requests,mode?3:2);
   }finally{await engine.shutdown();store.close();}
  }
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await fs.rm(root,{recursive:true,force:true});}
});
