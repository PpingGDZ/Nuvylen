import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {reserveOutput,publishOutput} from '../electron/output-files.mjs';

test('same-name concurrent publications preserve existing files and use separate targets',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-output-'));
 try{
  await fs.writeFile(path.join(root,'video.mp4'),'original');
  const a={title:'video',saveDir:root,output:'mp4'},b={...a};
  const tasks=[a,b];
  a.outputPath=reserveOutput(a,tasks);
  b.outputPath=reserveOutput(b,tasks);
  assert.notEqual(a.outputPath,b.outputPath);
  await fs.writeFile(a.outputPath,'created during download');
  const sa=path.join(root,'a.pending'),sb=path.join(root,'b.pending');
  await fs.writeFile(sa,'first');await fs.writeFile(sb,'second');
  await Promise.all([publishOutput(sa,a,tasks),publishOutput(sb,b,tasks)]);
  assert.notEqual(a.outputPath,b.outputPath);
  assert.equal(await fs.readFile(path.join(root,'video.mp4'),'utf8'),'original');
  assert.equal(await fs.readFile(path.join(root,'video (1).mp4'),'utf8'),'created during download');
  assert.equal(await fs.readFile(a.outputPath,'utf8'),'first');
  assert.equal(await fs.readFile(b.outputPath,'utf8'),'second');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('error policy keeps the staged file when a target appears during download',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-output-'));
 try{
  const task={title:'video',saveDir:root,output:'mp4'};
  task.outputPath=reserveOutput(task,[task],'error');
  const staged=path.join(root,'staged');
  await fs.writeFile(staged,'new');await fs.writeFile(task.outputPath,'old');
  await assert.rejects(publishOutput(staged,task,[task],'error'),/同名/);
  assert.equal(await fs.readFile(staged,'utf8'),'new');
  assert.equal(await fs.readFile(task.outputPath,'utf8'),'old');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('HLS output removes playlist suffix and never doubles the target extension',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-name-'));
 try{
  for(const [title,expected,outputPath] of [['index.m3u8','index.mp4',''],['episode.m3u8.mp4','episode.mp4',''],['film.mp4','film.mp4',''],['old-playlist','old-playlist.mp4',path.join(root,'old-playlist.m3u8')]]){
   const task={title,kind:'hls',saveDir:root,output:'mp4',outputPath};
   assert.equal(path.basename(reserveOutput(task,[task])),expected);
  }
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
