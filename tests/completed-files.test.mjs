import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {CompletedFiles} from '../electron/completed-files.mjs';

test('completed history follows deletion and restoration without changing tasks',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-files-'));
 try{
  const file=path.join(root,'video.mp4');
  await fs.writeFile(file,'test');
  const task={id:'video',status:'completed',outputPath:file},monitor=new CompletedFiles();
  assert.equal((await monitor.check([task]))[0].state,'available');
  await fs.unlink(file);
  assert.equal((await monitor.check([task]))[0].state,'missing');
  await fs.writeFile(file,'restored');
  assert.equal((await monitor.check([task]))[0].state,'available');
  assert.equal(task.status,'completed');
  assert.equal(task.fileState,undefined);
  assert.equal(monitor.state({...task,outputPath:path.join(root,'other.mp4')}),undefined);
  assert.equal((await monitor.check([{...task,outputPath:root}]))[0].state,'missing');
  assert.deepEqual(await monitor.check([{...task,status:'downloading'}]),[]);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test('access failures are distinguished from missing files',async()=>{
 const monitor=new CompletedFiles(async file=>{throw Object.assign(new Error(),{code:file==='deleted'?'ENOENT':'EACCES'});});
 const result=await monitor.check(['deleted','protected'].map(id=>({id,status:'completed',outputPath:id})));
 assert.deepEqual(result.map(item=>item.state),['missing','unavailable']);
});

test('metadata probes are bounded and simultaneous checks share work',async()=>{
 let active=0,peak=0,calls=0;
 const monitor=new CompletedFiles(async()=>{
  calls++;active++;peak=Math.max(peak,active);
  await new Promise(resolve=>setTimeout(resolve,10));active--;
  return {isFile:()=>true};
 });
 const tasks=Array.from({length:20},(_,id)=>({id:String(id),status:'completed',outputPath:`file-${id}`}));
 await monitor.check(tasks);
 assert.equal(peak,4);
 calls=0;
 await Promise.all([monitor.check([tasks[0]]),monitor.check([tasks[0]])]);
 assert.equal(calls,1);
});
