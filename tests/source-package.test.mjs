import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const source=await fs.readFile(new URL('../scripts/prepare-source.mjs',import.meta.url));
async function fixture(run){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'Nuvylen-source-test-'));
 const write=async(file,data='fixture')=>{const target=path.join(root,file);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,data);};
 try{
  for(const dir of ['electron','shared','src','native','patches','scripts','tests','licenses','.runtime'])await fs.mkdir(path.join(root,dir));
  await write('package.json',JSON.stringify({version:'0.0.0',license:'MIT'}));
  await write('LICENSE','MIT test fixture');await write('README.md','# Fixture');
  await write('scripts/prepare-source.mjs',source);
  await write('resources/engines/manifest.json','{}');
  const invoke=(args=['--preview','--stage-only'],env={})=>spawnSync(process.execPath,['scripts/prepare-source.mjs',...args],{cwd:root,env:{...process.env,...env},encoding:'utf8',windowsHide:true,timeout:15000});
  await run({root,write,invoke});
 }finally{
  assert.equal(path.dirname(root),os.tmpdir());
  assert.ok(path.basename(root).startsWith('Nuvylen-source-test-'));
  await fs.rm(root,{recursive:true,force:true,maxRetries:5});
 }
}

test('source staging includes reviewed docs and excludes personal/development files',async()=>fixture(async({root,write,invoke})=>{
 for(const file of ['README.en.md','docs/PUBLISHING.md','docs/assets/README.md','.github/ISSUE_TEMPLATE/bug_report.yml','src/App.tsx'])await write(file);
 for(const file of ['.env','.npmrc','发布准备进度.md','downloads/video.mp4','electron/history.db','electron/cookie.sqlite','docs/private-notes.md','scripts/private-probe.mjs','scripts/__pycache__/probe.pyc','src/stale.pyc','.runtime/secret.txt'])await write(file,'must not ship');
 const result=invoke();assert.equal(result.status,0,result.stderr);
 const report=JSON.parse(await fs.readFile(path.join(root,'test-results/source-repository-staging.json')));
 const inventory=JSON.parse(await fs.readFile(path.join(report.folder,'SOURCE_INVENTORY.json')));
 const files=inventory.files.map(item=>item.file);
 assert.ok(files.includes('docs/PUBLISHING.md'));assert.ok(files.includes('README.en.md'));assert.ok(files.includes('.github/ISSUE_TEMPLATE/bug_report.yml'));
 assert.ok(!files.some(file=>/private|\.env|\.npmrc|history|cookie|video|发布准备进度|__pycache__|\.pyc$/.test(file)));
 assert.equal(report.uploaded,false);assert.equal(report.preview,true);
 await assert.rejects(fs.access(path.join(root,'release')));
}));

test('privacy scan rejects a personal home path and removes incomplete staging',async()=>fixture(async({root,write,invoke})=>{
 const home=path.join(root,'PrivateUser');
 await write('src/private.ts',`export const home=${JSON.stringify(home)};`);
 const result=invoke(undefined,{USERPROFILE:home});
 assert.notEqual(result.status,0);assert.match(result.stderr,/Personal user path/);
 assert.deepEqual(await fs.readdir(path.join(root,'.runtime')),[]);
}));

test('privacy scan rejects a token without leaving staged source',async()=>fixture(async({root,write,invoke})=>{
 await write('src/secret.ts','gh'+'p_'+'a'.repeat(35));
 const result=invoke();assert.notEqual(result.status,0);assert.match(result.stderr,/Potential secret/);
 assert.deepEqual(await fs.readdir(path.join(root,'.runtime')),[]);
}));

test('unrecognized packaging flags fail before preparing files',async()=>fixture(async({root,invoke})=>{
 const result=invoke(['--preview','--upload']);
 assert.notEqual(result.status,0);assert.match(result.stderr,/Supported options/);
 assert.deepEqual(await fs.readdir(path.join(root,'.runtime')),[]);
}));

test('a linked root document is rejected',async()=>fixture(async({root,invoke})=>{
 const readme=path.join(root,'README.md');await fs.unlink(readme);
 try{await fs.symlink(path.join(root,'LICENSE'),readme);}
 catch(error){if(error.code==='EPERM'){await fs.mkdir(readme);}else throw error;}
 const result=invoke();assert.notEqual(result.status,0);assert.match(result.stderr,/regular file/);
}));

test('source staging preserves nested reviewed notices and checkers while excluding raw build artifacts',async()=>fixture(async({root,write,invoke})=>{
 const retained=[
  'distribution/ffmpeg/SOURCE_INDEX.json',
  'distribution/ffmpeg/rust-runtime-source-notices/rust-src/lib/rustlib/src/rust/library/compiler-builtins/LICENSE.txt',
  'distribution/ffmpeg/notice-candidates/example/include/COPYING',
  'distribution/ffmpeg/notice-candidates/example/COPYING.LIB',
  'distribution/ffmpeg/build-state/installed-pkgconfig/lib/pkgconfig/example.pc',
  'distribution/ffmpeg/generated-source/LAME_PREPARATION.patch',
  'scripts/verify-ffmpeg-generated.py','scripts/verify-ffmpeg-final-build.py','scripts/verify-ffmpeg-rust-runtime.py',
  'tests/ffmpeg_generated_test.py','tests/ffmpeg_final_build_test.py',
  'tests/ffmpeg_delivery_test.py','scripts/prepare-ffmpeg-delivery.py',
  'scripts/verify-ffmpeg-delivery.py','licenses/ffmpeg-dependencies/SOURCE_ACCESS.md',
  'licenses/ffmpeg-dependencies/THIRD_PARTY_NOTICES.txt'
 ];
 const excluded=[
  'distribution/ffmpeg/raw/runner.log','distribution/ffmpeg/raw/librav1e.a',
  'distribution/ffmpeg/raw/libstd.rlib','distribution/ffmpeg/raw/rust-src.tar.xz',
  'distribution/ffmpeg/raw/original.dockerbuild','distribution/ffmpeg/raw/private.crate',
  'distribution/ffmpeg/raw/__pycache__/probe.pyc'
 ];
 for(const file of [...retained,...excluded])await write(file,'review fixture');
 const result=invoke();assert.equal(result.status,0,result.stderr);
 const report=JSON.parse(await fs.readFile(path.join(root,'test-results/source-repository-staging.json')));
 const inventory=JSON.parse(await fs.readFile(path.join(report.folder,'SOURCE_INVENTORY.json')));
 const files=new Set(inventory.files.map(item=>item.file));
 for(const file of retained)assert.ok(files.has(file),`Missing reviewed material: ${file}`);
 for(const file of excluded)assert.ok(!files.has(file),`Unexpected raw artifact: ${file}`);
}));
