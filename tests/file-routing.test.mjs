import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resourceFetch} from '../electron/network.mjs';

test('file transfers preserve the system proxy route and hold its six slots until body cancellation',async()=>{
 let started=0;
 const systemSession={async resolveProxy(){return 'PROXY 127.0.0.1:7890';},async fetch(){started++;return new Response(new ReadableStream({start(controller){controller.enqueue(Buffer.from('fixture'));}}),{status:200});}};
 const settings={networkMode:'system',systemSession};const abort=new AbortController();
 const requests=Array.from({length:8},()=>resourceFetch('https://routing-fixture.invalid/file',settings,{fileTransfer:true,signal:abort.signal}));
 await new Promise(resolve=>setTimeout(resolve,30));assert.equal(started,6);
 const first=await requests[0];await first.body.cancel();await requests[6];assert.equal(started,7);
 abort.abort();await Promise.allSettled(requests);
 // Aborting active transfers must also release slots for future requests.
 const next=await resourceFetch('https://routing-fixture.invalid/file',settings,{fileTransfer:true});await next.body.cancel();assert.equal(started,8);
});

test('compatibility fallback on a system DIRECT route retains the same browser session',async()=>{
 let started=0;const systemSession={async resolveProxy(){return 'DIRECT';},async fetch(){started++;return new Response('compatible');}};
 const response=await resourceFetch('https://routing-fixture.invalid/file',{networkMode:'system',systemSession,fileCompatibility:true},{fileTransfer:true});
 assert.equal(await response.text(),'compatible');assert.equal(started,1);
});
