import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {Components} from '../electron/components.mjs';
const hash=data=>createHash('sha256').update(data).digest('hex');
async function fixture(){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-component-validation-'));
 const files=[],payloads=new Map();
 for(const name of ['first.exe','second.dll']){
  const data=Buffer.from(`exact ${name}`),packed=gzipSync(data);
  files.push({name,size:data.length,sha256:hash(data),packedSize:packed.length,packedSha256:hash(packed)});payloads.set(name,packed);
 }
 const catalog={version:'123456789abc',files};
 const manager=new Components(path.join(root,'base'),path.join(root,'recovery'),path.join(root,'user/components'),catalog,{githubRepository:'example/nuvylen',releaseTag:'components-123456789abc'});
 const assets=files.map(item=>({name:`Nuvylen-components-123456789abc-${item.name}.gz`,browser_download_url:`https://github.com/example/nuvylen/releases/download/components-123456789abc/${item.name}.gz`}));
 return {root,files,payloads,catalog,manager,assets,manifest:()=>new Response(JSON.stringify({assets}))};
}
test('failed component installs preserve verified downloads for retry and pin the release tag',async()=>{
 const f=await fixture();let fail=true,firstRequests=0;const manifests=[];
 const session={async fetch(url){
  if(url.includes('api.github.com')){manifests.push(url);return f.manifest();}
  const name=path.basename(new URL(url).pathname).replace(/\.gz$/,'');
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
  assert.ok(manifests.every(url=>url.endsWith('/releases/tags/components-123456789abc')));
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});
test('oversized compressed content is stopped before it can be installed',async()=>{
 const f=await fixture();
 try{
  await assert.rejects(f.manager.repair({async fetch(url){
   if(url.includes('api.github.com'))return f.manifest();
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
test('component manifests reject unsafe paths and untrusted download destinations',async()=>{
 const f=await fixture();
 try{
  assert.throws(()=>new Components('base','pack','installed',{...f.catalog,version:'..'}),/清单无效/);
  assert.throws(()=>new Components('base','pack','installed',{...f.catalog,files:[{...f.files[0],name:'../other.exe'}]}),/清单无效/);
  f.assets[0].browser_download_url='https://example.invalid/other.exe.gz';
  await assert.rejects(f.manager.repair({fetch:async()=>f.manifest()}),/安全检查/);
  await assert.rejects(fs.access(f.manager.installed),{code:'ENOENT'});
 }finally{await fs.rm(f.root,{recursive:true,force:true});}
});
