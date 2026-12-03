import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DownloadEngine} from '../electron/engine.mjs';

test('shutdown waits for post-completion cleanup before allowing the database to close',async()=>{
 const task={id:'fixture',status:'queued'},store={tasks:[task],settings:{concurrentTasks:1,globalConnections:1}};
 const engine=new DownloadEngine(store,{});
 let release,cleaned=false,closed=false;
 const barrier=new Promise(resolve=>release=resolve);
 engine.run=async()=>{task.status='completed';await barrier;assert.equal(closed,false);cleaned=true;};
 engine.schedule();assert.equal(task.status,'completed');
 const stopped=engine.shutdown().then(()=>closed=true);
 await new Promise(resolve=>setTimeout(resolve,20));assert.equal(closed,false);
 release();await stopped;assert.equal(cleaned,true);assert.equal(engine.running.size,0);assert.equal(closed,true);
});
