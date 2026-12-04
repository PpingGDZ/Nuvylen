import fs from 'node:fs';import path from 'node:path';import http from 'node:http';import {spawnSync} from 'node:child_process';import assert from 'node:assert/strict';
import {Store,defaults,ownedWorkDir} from '../electron/core.mjs';import {DownloadEngine} from '../electron/engine.mjs';
import {createHash} from 'node:crypto';
const root=path.resolve('.runtime/media-test');fs.mkdirSync(root,{recursive:true});const tools=Object.fromEntries([['re','N_m3u8DL-RE.exe'],['ffmpeg','ffmpeg.exe'],['ffprobe','ffprobe.exe']].map(([k,v])=>[k,path.resolve(process.env.NUVYLEN_TEST_TOOLS||'resources/engines',v)]));
if(process.env.NUVYLEN_TEST_ENGINE)tools.re=path.resolve(process.env.NUVYLEN_TEST_ENGINE);
for(const bin of Object.values(tools))assert.ok(fs.existsSync(bin),`Missing ${bin}`);
function ff(args){const r=spawnSync(tools.ffmpeg,['-hide_banner','-loglevel','error','-y',...args],{windowsHide:true,encoding:'utf8',cwd:fixture});assert.equal(r.status,0,r.stderr);}
const fixture=path.join(root,'fixture');fs.mkdirSync(fixture,{recursive:true});
ff(['-f','lavfi','-i','testsrc2=size=320x180:rate=25','-f','lavfi','-i','sine=frequency=440:sample_rate=44100','-t','12','-c:v','libopenh264','-b:v','800k','-g','25','-c:a','aac','-f','hls','-hls_time','1','-hls_playlist_type','vod','-hls_segment_filename',path.join(fixture,'segment%02d.ts'),path.join(fixture,'plain.m3u8')]);
ff(['-i',path.join(fixture,'plain.m3u8'),'-c','copy',path.join(fixture,'direct.mp4')]);
ff(['-i',path.join(fixture,'direct.mp4'),'-c','copy','-f','hls','-hls_time','1','-hls_playlist_type','vod','-hls_segment_type','fmp4','-hls_fmp4_init_filename','init.mp4','-hls_segment_filename',path.join(fixture,'fmp4%02d.m4s'),path.join(fixture,'fmp4.m3u8')]);
ff(['-i',path.join(fixture,'direct.mp4'),'-c','copy','-f','dash','-seg_duration','2',path.join(fixture,'stream.mpd')]);
fs.writeFileSync(path.join(fixture,'key.bin'),Buffer.alloc(16,7));
fs.writeFileSync(path.join(fixture,'key-info.txt'),`key.bin\n${path.join(fixture,'key.bin')}\n`);
ff(['-i',path.join(fixture,'direct.mp4'),'-c','copy','-f','hls','-hls_time','1','-hls_playlist_type','vod','-hls_key_info_file',path.join(fixture,'key-info.txt'),'-hls_segment_filename',path.join(fixture,'encrypted%02d.ts'),path.join(fixture,'encrypted.m3u8')]);
const requests=new Map();let slow=false;
const server=http.createServer((req,res)=>{const name=path.basename(new URL(req.url,'http://localhost').pathname);const file=path.join(fixture,name);requests.set(name,(requests.get(name)||0)+1);if(!fs.existsSync(file)){res.writeHead(404);return res.end();}const stat=fs.statSync(file);let start=0;const range=req.headers.range;if(range){start=Number(range.match(/bytes=(\d+)/)?.[1]||0);res.writeHead(206,{'Content-Type':'video/mp4','Content-Length':stat.size-start,'Content-Range':`bytes ${start}-${stat.size-1}/${stat.size}`,'ETag':'"fixture-1"'});}else res.writeHead(200,{'Content-Type':name.endsWith('m3u8')?'application/vnd.apple.mpegurl':name.endsWith('ts')?'video/mp2t':'video/mp4','Content-Length':stat.size,'ETag':'"fixture-1"'});const send=()=>{if(!res.destroyed)fs.createReadStream(file,{start}).pipe(res);};if(slow&&name.endsWith('.ts'))setTimeout(send,350);else send();});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`;
const store=new Store(path.join(root,`state-${Date.now()}`),defaults(root));store.saveSettings({...store.settings,networkMode:'direct',allowLocalNetwork:true,threads:1,cleanup:true,concurrentTasks:1});const engine=new DownloadEngine(store,tools);
const wait=async(task,predicate,timeout=45000)=>{const start=Date.now();while(!predicate(task)){if(task.status==='failed')throw new Error(`${task.error}\n${task.logs.join('\n')}`);if(Date.now()-start>timeout)throw new Error(`Timeout ${task.status}`);await new Promise(resolve=>setTimeout(resolve,100));}};
const results=[];
try{
 for(const [file,pause]of [['plain.m3u8',true],['encrypted.m3u8',false],['direct.mp4',false],['fmp4.m3u8',false],['stream.mpd',false]]){
  slow=pause;const task=store.add({url:`${origin}/${file}`,title:`测试-${file}-${Date.now()}`});engine.schedule();
  if(pause){
   await wait(task,t=>t.completedSegments>=1);
   await engine.pause(task.id);
   assert.equal(task.status,'paused');
   assert.ok(fs.existsSync(ownedWorkDir(task.cacheRoot,task.id)));
   // Simulate a previous engine finishing its MP4 before the task was paused
   // during merge. The resumed run must not include that stale track twice.
   fs.copyFileSync(path.join(fixture,'direct.mp4'),path.join(ownedWorkDir(task.cacheRoot,task.id),'source','media.mp4'));
   const firstRequests=requests.get('segment00.ts');
   const previous=task.url;
   await assert.rejects(engine.replaceLink(task,origin+'/fmp4.m3u8'),/原缓存已保留/);
   assert.equal(task.url,previous);
   await engine.replaceLink(task,previous+'?renewed');
   await wait(task,t=>t.status==='completed');
   assert.equal(requests.get('segment00.ts'),firstRequests,'First segment must be reused');
  }
  await wait(task,t=>t.status==='completed');
  // Publishing the finished file precedes asynchronous cache cleanup. Inspect
  // cleanup only after the task's full lifecycle has settled.
  await wait(task,t=>!engine.running.has(t.id));
  assert.ok(fs.existsSync(task.outputPath));assert.ok(!fs.existsSync(ownedWorkDir(task.cacheRoot,task.id)),'Cache not cleaned');
  ff(['-i',task.outputPath,'-f','null','-']);
  if(pause){
   const probe=spawnSync(tools.ffprobe,['-v','error','-show_entries','stream=codec_type','-of','json',task.outputPath],{windowsHide:true,encoding:'utf8'});
   assert.equal(probe.status,0,probe.stderr);assert.equal(JSON.parse(probe.stdout).streams.length,2,'A stale completed track must not duplicate audio/video after resuming');
  }
  results.push({file,status:task.status,duration:task.duration,bytes:task.downloaded,pauseResume:pause,cacheCleaned:task.cacheCleaned});
 }
 const report={passed:true,engineSha256:createHash('sha256').update(fs.readFileSync(tools.re)).digest('hex'),results};
 console.log(JSON.stringify({...report,requests:Object.fromEntries(requests)},null,2));fs.mkdirSync('test-results',{recursive:true});fs.writeFileSync('test-results/media-integration.json',JSON.stringify(report,null,2));
}finally{await engine.shutdown();store.close();await new Promise(resolve=>server.close(resolve));}


