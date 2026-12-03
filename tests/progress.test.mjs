import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
import {CacheProgress} from '../electron/cache-progress.mjs';import {connectionBudget} from '../electron/engine.mjs';
import {DownloadEngine} from '../electron/engine.mjs';
test('cache speed smooths short write gaps and drops to zero during a real stall',()=>{
 let now=0;
 const monitor=new CacheProgress('test',()=>{},{now:()=>now});
 const sample=(at,bytes)=>{
  now=at;monitor.files.set('part',{bytes,complete:false});monitor.sample(at===0);
  return monitor.snapshot.speed;
 };
 assert.equal(sample(0,10_000),0);
 assert.equal(sample(1000,14_000),4000);
 assert.equal(sample(2000,14_000),2000);
 assert.equal(sample(3000,22_000),4000);
 assert.equal(sample(6000,22_000),0);
 assert.equal(sample(7000,23_000),1000);
 assert.equal(sample(8000,21_000),0);
});
test('connection budget bounds combined worker concurrency',()=>{for(let tasks=1;tasks<=5;tasks++)for(let cap=1;cap<=32;cap++){const b=connectionBudget({concurrentTasks:tasks,threads:32,globalConnections:cap});assert.ok(b.tasks*b.threads<=cap);}assert.deepEqual(connectionBudget({concurrentTasks:5,threads:6,globalConnections:12}),{tasks:5,threads:2});});
test('scheduler preserves single-task parallelism and reserves the total budget',()=>{
 const store={settings:{concurrentTasks:5,threads:6,globalConnections:12},tasks:[{id:'a',status:'queued'}]};const engine=new DownloadEngine(store,{});engine.run=()=>new Promise(()=>{});engine.schedule();assert.equal(engine.running.get('a').threads,6);store.tasks[0].status='downloading';store.tasks.push({id:'b',status:'queued'});engine.schedule();assert.equal(engine.running.get('b').threads,6);store.tasks[1].status='downloading';store.tasks.push({id:'c',status:'queued'});engine.schedule();assert.equal(engine.running.size,2);assert.ok(!engine.running.has('c'));
});
test('refreshes known partial files even when the watcher misses writes',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-poll-'));
 let monitor;
 try{
  const partial=path.join(root,'00.ts.tmp');
  await fs.writeFile(partial,Buffer.alloc(900));
  monitor=await new CacheProgress(root,()=>{},{watch:false}).start();
  await fs.appendFile(partial,Buffer.alloc(1800));
  await monitor.flush();
  assert.equal(monitor.snapshot.downloaded,2700);
  await fs.rename(partial,path.join(root,'00.ts'));
  await monitor.flush();
  assert.equal(monitor.snapshot.downloaded,2700);
  assert.equal(monitor.snapshot.completedSegments,1);
 }finally{await monitor?.close();await fs.rm(root,{recursive:true,force:true});}
});
test('ten queued jobs start with independent workers and the eleventh waits',()=>{
 const store={settings:{concurrentTasks:10,threads:8,globalConnections:0},tasks:Array.from({length:11},(_,i)=>({id:String(i),status:'queued'}))};
 const engine=new DownloadEngine(store,{});engine.run=()=>new Promise(()=>{});engine.schedule();
 assert.equal(engine.running.size,10);assert.ok([...engine.running.values()].every(run=>run.threads===8));
});
test('cache progress measures bytes and complete segments without counting rename twice',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-progress-'));let monitor;const samples=[];
 try{await fs.writeFile(path.join(root,'meta_selected.json'),JSON.stringify([{Playlist:{MediaParts:[{MediaSegments:[{Index:0},{Index:1},{Index:2}]}]}}]));await fs.writeFile(path.join(root,'000.ts.tmp'),Buffer.alloc(500));
 monitor=await new CacheProgress(root,p=>samples.push(p),{interval:50}).start();assert.equal(samples[0].downloaded,500);assert.equal(samples[0].completedSegments,0);assert.equal(samples[0].speed,0);
 await fs.writeFile(path.join(root,'000.ts.tmp'),Buffer.alloc(2000));await fs.rename(path.join(root,'000.ts.tmp'),path.join(root,'000.ts'));await new Promise(resolve=>setTimeout(resolve,200));
 const last=samples.at(-1);assert.equal(last.downloaded,2000);assert.equal(last.completedSegments,1);assert.equal(last.totalSegments,3);assert.ok(samples.some(p=>p.speed>0));assert.ok(last.progress>30&&last.progress<32);
 await monitor.close();monitor=null;const restored=[];const hydration=await new CacheProgress(root,p=>restored.push(p),{watch:false}).start();await hydration.close();assert.equal(restored[0].downloaded,2000);assert.equal(restored[0].speed,0);
 }finally{await monitor?.close();await fs.rm(root,{recursive:true,force:true});}
});
