import test from 'node:test';
import assert from 'node:assert/strict';
import {checkUpdates,updatePage,UpdateService} from '../electron/releases.mjs';
test('local builds do not invent a repository or contact a release service',async()=>{
 const result=await checkUpdates({fetch:()=>assert.fail('no online request allowed')},'','0.1.2');
 assert.equal(result.state,'unconfigured');
 for(const invalid of ['https://example.com','owner/repo/../../x','owner/repo?secret',''])assert.equal(updatePage(invalid),null);
});
test('update checks compare numeric stable versions and never execute remote content',async()=>{
 const session=tag=>({fetch:async()=>new Response(JSON.stringify([{tag_name:tag}]))});
 assert.equal((await checkUpdates(session('v0.1.10'),'owner/repo','0.1.2')).state,'available');
 assert.equal((await checkUpdates(session('v0.1.2'),'owner/repo','0.1.2')).state,'current');
 assert.equal((await checkUpdates(session('v0.1.1'),'owner/repo','0.1.2')).state,'current');
 assert.equal((await checkUpdates({fetch:async()=>new Response('',{status:404})},'owner/repo','0.1.2')).state,'unpublished');
 assert.equal((await checkUpdates(session('components-abcdef'),'owner/repo','0.1.2')).state,'unpublished');
 await assert.rejects(checkUpdates(session('v1.0.0'),'owner/repo','invalid'),/版本信息/);
});

test('component packs, drafts and prereleases never become app updates; destination is constructed locally',async()=>{
 const requests=[];
 const result=await checkUpdates({fetch:async(url,options)=>{
  requests.push({url,options});
  return new Response(JSON.stringify([
   {tag_name:'components-abcdef'},{tag_name:'v9.0.0',draft:true},{tag_name:'v8.0.0',prerelease:true},
   {tag_name:'v0.1.4',html_url:'https://evil.invalid',body:'<script>alert(1)</script>'},
   {tag_name:'v0.1.10',html_url:'file:///x',body:'a'.repeat(9000),name:'New\0 release'},
  ]));
 }},'owner/repo','0.1.2');
 assert.equal(result.version,'v0.1.10');
 assert.equal(result.url,'https://github.com/owner/repo/releases/tag/v0.1.10');
 assert.equal(result.summary.length,8000);assert.equal(result.title,'New release');
 assert.equal(requests.length,1);assert.equal(requests[0].options.credentials,'omit');
 assert.equal(requests[0].options.redirect,'error');assert.equal(requests[0].options.referrerPolicy,'no-referrer');
 for(const invalid of ['../v1.0.0','v1.0.0?token=secret','v1.0.0-beta','1.0.9007199254740992'])assert.equal(updatePage('owner/repo',invalid),null);
});
test('bounded pagination can find app releases behind a page of component packs',async()=>{
 let calls=0;
 const result=await checkUpdates({fetch:async()=>new Response(JSON.stringify(++calls===1?Array.from({length:100},()=>({tag_name:'components-build'})):[{tag_name:'v1.2.3'}]))},'owner/repo','0.1.2');
 assert.equal(result.version,'v1.2.3');assert.equal(calls,2);
 await assert.rejects(checkUpdates({fetch:async()=>new Response(' '.repeat(1024*1024+1))},'owner/repo','0.1.2'),/过大/);
 await assert.rejects(checkUpdates({fetch:async()=>new Response('',{status:429})},'owner/repo','0.1.2'),/429/);
});
const DAY=86400000;
function fixture(){
 let time=1800000000000,ready=false,id=0,calls=0,payload=[{tag_name:'v0.2.0',body:'Release notes'}],stored=null,changed=0;
 const timers=new Map(),store={settings:{autoCheckUpdates:true},getState:()=>structuredClone(stored),setState:(_key,value)=>{stored=structuredClone(value);}};
 const options={store,repository:'owner/repo',currentVersion:'0.1.2',session:{fetch:async()=>{calls++;if(payload instanceof Error)throw payload;return new Response(JSON.stringify(payload));}},ready:()=>ready,changed:()=>changed++,now:()=>time,setTimer:(fn,ms)=>{const key=++id;timers.set(key,{fn,at:time+ms});return key;},clearTimer:key=>timers.delete(key)};
 return {store,options,timers,make:()=>new UpdateService(options),enable:()=>{ready=true;},advance:async ms=>{time+=ms;const due=[...timers].filter(([,t])=>t.at<=time);for(const [key,t]of due){timers.delete(key);t.fn();}await new Promise(setImmediate);},calls:()=>calls,payload:value=>{payload=value;},saved:()=>structuredClone(stored),changed:()=>changed};
}
test('automatic checks wait for consent/setup, delay launch work and deduplicate manual/background calls',async()=>{
 const f=fixture(),service=f.make();service.schedule();assert.equal(f.timers.size,0);assert.equal(f.calls(),0);
 await assert.rejects(service.check({manual:true}),/组件/);
 f.enable();service.schedule();await f.advance(9999);assert.equal(f.calls(),0);
 await f.advance(1);assert.equal(f.calls(),1);assert.equal(service.status().noticeVisible,true);
 service.schedule();await f.advance(DAY-1);assert.equal(f.calls(),1);
 await f.advance(1);assert.equal(f.calls(),2);
 const a=service.check({manual:true}),b=service.check({manual:true});assert.equal(a,b);await a;assert.equal(f.calls(),3);
 service.close();assert.equal(f.timers.size,0);
});
test('opt out, failures, reminders and skipped versions persist across restarts without modifying tasks',async()=>{
 const f=fixture();f.enable();let service=f.make();f.store.tasks=[{id:'keep',status:'paused'}];const tasks=structuredClone(f.store.tasks);
 f.store.settings.autoCheckUpdates=false;service.schedule();assert.equal(f.timers.size,0);
 await service.check({manual:true});assert.equal(f.calls(),1);assert.equal(service.status().noticeVisible,true);
 service.action({action:'later',version:'v0.2.0'});assert.equal(service.status().noticeVisible,false);service.close();
 service=f.make();assert.equal(service.status().noticeVisible,false);service.schedule();await f.advance(DAY);assert.equal(service.status().noticeVisible,true);assert.equal(f.calls(),1);
 service.action({action:'ignore',version:'v0.2.0'});service.close();service=f.make();assert.equal(service.status().ignored,true);
 await service.check({manual:true});assert.equal(service.status().noticeVisible,false);
 f.payload([{tag_name:'v0.3.0'}]);await service.check({manual:true});assert.equal(service.status().noticeVisible,true);
 assert.throws(()=>service.action({action:'ignore',version:'v0.2.0'}),/更新操作/);
 assert.throws(()=>service.page('https://evil.invalid'),/更新操作/);
 assert.equal(service.page('v0.3.0'),'https://github.com/owner/repo/releases/tag/v0.3.0');
 f.store.settings.autoCheckUpdates=true;f.payload(new Error('offline'));await assert.rejects(service.check({manual:true}),/offline/);
 assert.equal(service.status().version,'v0.3.0');const calls=f.calls();service.close();
 service=f.make();service.schedule();await f.advance(DAY-1);assert.equal(f.calls(),calls);await f.advance(1);assert.equal(f.calls(),calls+1);
 assert.deepEqual(f.store.tasks,tasks);service.close();
 const upgraded=new UpdateService({...f.options,currentVersion:'0.3.0'});assert.equal(upgraded.status().noticeVisible,false);upgraded.close();
});
test('shutdown aborts an in-flight check and suppresses writes/events after close',async()=>{
 const f=fixture();f.enable();let signal;
 const service=new UpdateService({...f.options,session:{fetch:(_url,options)=>new Promise((_resolve,reject)=>{signal=options.signal;signal.addEventListener('abort',()=>reject(signal.reason),{once:true});})}});
 const pending=service.check({manual:true});const saved=f.saved(),count=f.changed();await service.close();await assert.rejects(pending);
 assert.equal(signal.aborted,true);assert.deepEqual(f.saved(),saved);assert.equal(f.changed(),count);assert.equal(f.timers.size,0);
});
