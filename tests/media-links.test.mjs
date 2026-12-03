import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {mediaLinkCandidates,mediaLinkHeaders} from '../electron/media-links.mjs';
import {inspectSource} from '../electron/network.mjs';
import {Store,defaults} from '../electron/core.mjs';
import {DownloadEngine} from '../electron/engine.mjs';

const wrap=u=>'https://media.mkei.cc/mp4/v3/68685393350eebd84eb2/'+Buffer.from(JSON.stringify({v:3,u})).toString('base64url');
const primary='https://primary.example.test/original.mp4',mirror='https://mirror.example.test/original.mp4';
const publicDns=()=>mock.method(dns,'lookup',async()=>[{address:'93.184.216.34',family:4}]);
const settings=session=>({...defaults(os.tmpdir()),networkMode:'system',systemSession:session});

test('known v3 media envelopes accept a single source or deduplicated ordered mirrors',()=>{
 assert.deepEqual(mediaLinkCandidates(wrap(primary)),[primary]);
 assert.deepEqual(mediaLinkCandidates(wrap([primary,mirror,primary])),[primary,mirror]);
 for(const url of [wrap(primary).replace('media.mkei.cc','example.com'),wrap(primary).replace('/v3/','/v4/'),wrap(primary).replace('https:','http:'),'https://media.mkei.cc/mp4/v3/invalid/not-json'])assert.deepEqual(mediaLinkCandidates(url),[]);
 assert.deepEqual(mediaLinkCandidates(wrap(['file:///secret','https://user:secret@host.test/a.mp4','https://media.mkei.cc/recursive','http://host.test/a.mp4',primary])),[primary]);
 assert.deepEqual(mediaLinkCandidates(wrap(Array(9).fill(primary))),[]);
});

test('media source changes preserve public request information and strip credentials case-insensitively',()=>{
 const headers=mediaLinkHeaders({cOoKiE:'private',AUTHORIZATION:'Bearer secret','Proxy-Authorization':'secret',Host:'media.mkei.cc',Range:'bytes=100-',Referer:'https://source.example.test/','User-Agent':'fixture'});
 assert.deepEqual(headers,{referer:'https://source.example.test/','user-agent':'fixture'});
});

test('a refused envelope resolves to a verified MP4 mirror; ordinary forbidden resources remain errors',async()=>{
 const lookup=publicDns(),calls=[];
 const session={async fetch(url){calls.push(url);if(url.startsWith('https://media.mkei.cc/'))return new Response('Forbidden',{status:403});if(url===primary)return new Response('gone',{status:404});if(url===mirror)return new Response(Buffer.from('....ftyp....'),{headers:{'Content-Type':'video/mp4','Content-Length':'12'}});return new Response('Forbidden',{status:403});}};
 try{
  const info=await inspectSource(wrap([primary,mirror]),settings(session));
  assert.equal(info.kind,'file');assert.equal(info.extension,'mp4');assert.equal(info.downloadUrl,mirror);
  assert.equal(info.resolvedFrom,'media.mkei.cc');assert.equal(info.total,12);
  assert.deepEqual(calls,[wrap([primary,mirror]),primary,mirror]);
  await assert.rejects(inspectSource('https://other.example.test/refused.mp4',settings(session)),/403/);
 }finally{lookup.mock.restore();}
});

test('envelope fallback rejects local targets and non-media responses, and cancellation stops mirror probing',async()=>{
 const lookup=publicDns(),calls=[];
 const session={async fetch(url){calls.push(url);return url.startsWith('https://media.mkei.cc/')?new Response('Forbidden',{status:403}):new Response('<html>login</html>',{headers:{'Content-Type':'text/html'}});}};
 try{
  const url=wrap(['https://127.0.0.1/private.mp4',mirror]);
  await assert.rejects(inspectSource(url,{...settings(session),allowLocalNetwork:true}),/原始媒体地址.*暂时不可用/);
  assert.equal(calls.some(url=>url.includes('127.0.0.1')),false);
  assert.deepEqual(calls,[url,mirror]);
  const controller=new AbortController();calls.length=0;
  session.fetch=async url=>{calls.push(url);controller.abort();return new Response('Forbidden',{status:403});};
  await assert.rejects(inspectSource(wrap([primary,mirror]),settings(session),{},controller.signal));
  assert.equal(calls.length,1);
 }finally{lookup.mock.restore();}
});

test('a successful envelope is left intact and ordinary HLS parsing stays unchanged',async()=>{
 const lookup=publicDns();let calls=0;
 const session={async fetch(url){calls++;return url.endsWith('.m3u8')?new Response('#EXTM3U\n#EXTINF:2,\nhttps://segment.example.test/1.ts\n#EXT-X-ENDLIST\n',{headers:{'Content-Type':'application/vnd.apple.mpegurl'}}):new Response(Buffer.from('....ftyp....'),{headers:{'Content-Type':'video/mp4','Content-Length':'12'}});}};
 try{
  const url=wrap(primary),info=await inspectSource(url,settings(session));
  assert.equal(info.url,url);assert.equal(info.downloadUrl,undefined);assert.equal(calls,1);
  const hls=await inspectSource('https://playlist.example.test/index.m3u8',settings(session));
  assert.equal(hls.kind,'hls');assert.equal(hls.duration,2);assert.equal(hls.downloadUrl,undefined);
 }finally{lookup.mock.restore();}
});

test('engine downloads resolved media byte-for-byte with ranges while retaining the original copied link',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-envelope-')),lookup=publicDns();
 const payload=Buffer.alloc(5*1024*1024+31);for(let i=0;i<payload.length;i++)payload[i]=(i*19)%251;payload.write('ftyp',4);
 const requests=[];
 const session={resolveProxy:async()=> 'PROXY local-fixture:9',async fetch(url,options={}){
  const range=new Headers(options.headers).get('range');requests.push({url,range});
  if(url.startsWith('https://media.mkei.cc/'))return new Response('Forbidden',{status:403});
  assert.equal(url,primary);
  const common={'Content-Type':'video/mp4',ETag:'"fixture-media-v1"','Accept-Ranges':'bytes'};
  if(range){const [,a,b]=range.match(/^bytes=(\d+)-(\d+)$/),start=Number(a),end=Number(b);return new Response(payload.subarray(start,end+1),{status:206,headers:{...common,'Content-Length':String(end-start+1),'Content-Range':`bytes ${start}-${end}/${payload.length}`}});}
  return new Response(payload,{headers:{...common,'Content-Length':String(payload.length)}});
 }};
 const store=new Store(path.join(root,'state'),defaults(root));store.saveSettings({...store.settings,networkMode:'system',threads:4,globalConnections:4,cleanup:true,notifications:false});
 const engine=new DownloadEngine(store,{},()=>({}),session),url=wrap(primary);
 try{
  const task=store.add({url,title:'old envelope name'});engine.schedule();
  const deadline=Date.now()+10000;while(!['completed','failed'].includes(task.status)&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(task.status,'completed',task.error);assert.equal(task.url,url);assert.equal(task.resolvedUrl,primary);
  assert.equal(task.output,'mp4');assert.equal(path.basename(task.outputPath),'original.mp4');
  assert.deepEqual(await fs.readFile(task.outputPath),payload);
  assert.equal(requests.filter(row=>row.url===url).length,1,'range requests use the media source instead of the refused wrapper');
  assert.ok(requests.filter(row=>row.range).length>=2);assert.ok(task.logs.some(line=>line.includes('已解析视频中转地址')));
 }finally{await engine.shutdown();store.close();lookup.mock.restore();await fs.rm(root,{recursive:true,force:true});}
});
