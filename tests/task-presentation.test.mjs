import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {taskFileName,compactFileName,fileExtension} from '../shared/task-presentation.mjs';
import {reserveOutput,publishOutput} from '../electron/output-files.mjs';

test('old history and reserved downloads display the actual output name without changing engine titles',()=>{
 for(const status of ['downloading','paused','failed','completed']){
  const task={status,title:'index',fileName:'index.m3u8',outputPath:'C:\\Downloads\\index (2).mp4'};
  assert.equal(taskFileName(task),'index (2).mp4');
  assert.equal(compactFileName(taskFileName(task)),'index (2)');
  assert.equal(fileExtension(task),'mp4');
  assert.equal(task.title,'index');
 }
 assert.equal(taskFileName({title:'archive.zip'}),'archive.zip');
 assert.equal(taskFileName({outputPath:'/videos/片段 (1).mp4'}),'片段 (1).mp4');
});

test('short filenames keep collision numbers visible, including long names and Chinese',()=>{
 assert.equal(compactFileName('index.mp4'),'index');
 assert.equal(compactFileName('.env'),'.env');
 assert.equal(fileExtension({title:'.env'}),'');
 assert.equal(compactFileName('index (1).mp4'),'index (1)');
 assert.equal(compactFileName('long-filename (12).zip'),'long… (12)');
 assert.equal(compactFileName('中文视频长文件名 (2).mp4'),'中文… (2)');
 assert.notEqual(compactFileName('long-filename (1).mp4'),compactFileName('long-filename (2).mp4'));
});

test('publication collisions immediately change the display name to the file actually written',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-visible-name-'));
 try{
  await fs.writeFile(path.join(root,'index.mp4'),'keep original');
  const task={title:'index',kind:'hls',output:'mp4',saveDir:root};
  task.outputPath=reserveOutput(task,[task]);
  assert.equal(taskFileName(task),'index (1).mp4');
  await fs.writeFile(task.outputPath,'another application wrote this');
  const staged=path.join(root,'pending');await fs.writeFile(staged,'downloaded video');
  await publishOutput(staged,task,[task]);
  assert.equal(taskFileName(task),'index (2).mp4');
  assert.equal(await fs.readFile(task.outputPath,'utf8'),'downloaded video');
  assert.equal(task.title,'index');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
