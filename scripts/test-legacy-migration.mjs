import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {Store,defaults,ownedWorkDir} from '../electron/core.mjs';
import {DownloadEngine} from '../electron/engine.mjs';
const legacy=process.env.NUVYLEN_LEGACY_APP_DIR;
if(!legacy)throw new Error('Set NUVYLEN_LEGACY_APP_DIR to the preserved previous resources/app directory.');
const {Store:OldStore,defaults:oldDefaults}=await import(pathToFileURL(path.join(legacy,'electron/core.mjs')).href);
const {DownloadEngine:OldEngine}=await import(pathToFileURL(path.join(legacy,'electron/engine.mjs')).href);
const root=await fsp.mkdtemp(path.resolve('.runtime/Nuvylen-legacy-migration-'));
const fixture=path.resolve('.runtime/media-test/fixture'),requests=new Map();
const tools={re:path.resolve('resources/engines/N_m3u8DL-RE.exe'),ffmpeg:path.resolve('resources/engines/ffmpeg.exe'),ffprobe:path.resolve('resources/engines/ffprobe.exe')};
const server=http.createServer((req,res)=>{
 const name=path.basename(new URL(req.url,'http://localhost').pathname),file=path.join(fixture,name);
 if(!fs.existsSync(file)){res.writeHead(404);return res.end();}
 requests.set(name,(requests.get(name)||0)+1);
 const send=()=>{if(res.destroyed)return;res.writeHead(200,{'Content-Length':fs.statSync(file).size,'Content-Type':name.endsWith('m3u8')?'application/vnd.apple.mpegurl':'video/mp2t'});fs.createReadStream(file).pipe(res);};
 if(name.endsWith('.ts'))setTimeout(send,300);else send();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let oldStore,newStore,oldEngine,newEngine;
const wait=async predicate=>{const until=Date.now()+45000;while(!predicate()){if(Date.now()>until)throw new Error('Migration download timed out');await new Promise(resolve=>setTimeout(resolve,50));}};
try{
 const profile=path.join(root,'profile');
 oldStore=new OldStore(profile,oldDefaults(root));
 oldStore.saveSettings({...oldStore.settings,networkMode:'direct',allowLocalNetwork:true,threads:1,concurrentTasks:1,cleanup:false,saveDir:path.join(root,'downloads'),cacheDir:path.join(root,'cache')});
 oldEngine=new OldEngine(oldStore,tools);
 const original=oldStore.add({url:`http://127.0.0.1:${server.address().port}/plain.m3u8`,title:'legacy-resume'});
 oldEngine.schedule();
 await wait(()=>original.completedSegments>=1||original.status==='failed');
 assert.notEqual(original.status,'failed',original.error);
 await oldEngine.pause(original.id);await oldEngine.shutdown();oldEngine=null;
 const firstCount=requests.get('segment00.ts');
 assert.ok(fs.existsSync(path.join(original.cacheRoot,`liuguang-${original.id}`)));
 oldStore.close();oldStore=null;
 newStore=new Store(profile,defaults(root));
 const task=newStore.tasks[0];
 assert.equal(task.id,original.id);assert.equal(task.status,'paused');
 assert.equal(newStore.settings.saveDir,path.join(root,'downloads'));
 newStore.saveSettings({...newStore.settings,cleanup:true});
 newEngine=new DownloadEngine(newStore,tools);
 newEngine.queue(task);newEngine.schedule();
 await wait(()=>['completed','failed'].includes(task.status));
 assert.equal(task.status,'completed',task.error);
 await wait(()=>!newEngine.running.has(task.id));
 assert.equal(requests.get('segment00.ts'),firstCount,'a completed legacy segment must be reused after the directory is renamed');
 assert.ok(fs.existsSync(task.outputPath));assert.equal(fs.existsSync(ownedWorkDir(task.cacheRoot,task.id)),false);
 assert.ok(fs.existsSync(path.join(profile,'nuvylen.sqlite')));
 console.log('Real legacy HLS migration passed: unchanged task ID, SQLite rename, cache rename, completed-segment reuse, validated MP4 and cleanup.');
 await fsp.writeFile('test-results/legacy-migration.json',JSON.stringify({passed:true,firstSegmentRequests:firstCount,taskIdPreserved:true,cacheResumed:true}));
}finally{
 await oldEngine?.shutdown();await newEngine?.shutdown();oldStore?.close();newStore?.close();
 server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
 const relative=path.relative(path.resolve('.runtime'),root);
 if(relative.startsWith('Nuvylen-legacy-migration-')&&!relative.includes(path.sep))await fsp.rm(root,{recursive:true,force:true,maxRetries:5});
}
