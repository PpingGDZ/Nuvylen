import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {_electron} from 'playwright';
import {Store,defaults,ownedWorkDir} from '../electron/core.mjs';
import {Components} from '../electron/components.mjs';
import {planSignedRanges} from '../electron/signed-download.mjs';

// Isolated packaged regression. All fixture requests are handled in process;
// no real signed link, browser credential, user task or network transfer is used.
const workspace=path.resolve(import.meta.dirname,'..');
const root=await fs.mkdtemp(path.join(workspace,'.runtime/Nuvylen-signed-recovery-'));
const executable=path.resolve(process.env.NUVYLEN_TEST_EXE||'release/Nuvylen-0.1.2/Nuvylen.exe');
const url=signature=>`https://fixture.blob.core.windows.net/container/download.zip?sv=2025-11-05&sp=r&sr=b&sig=${signature}&se=2026-12-02T09%3A13%3A19Z`;
const total=16*1024*1024+57,block=2*1024*1024;
const payload=Buffer.alloc(total);for(let i=0;i<total;i++)payload[i]=(i*7+17)%251;
const offsets=Array.from({length:Math.ceil(total/block)},(_,i)=>i===0?block:Math.min(127+i,total-i*block));
const reusedBytes=offsets.reduce((a,b)=>a+b,0),plan=planSignedRanges(offsets,block,total,4);
const store=new Store(root,defaults(root));
store.saveSettings({...store.settings,networkMode:'system',allowLocalNetwork:false,threads:4,cleanup:true,notifications:false,theme:'light'});
const task=store.add({url:url('old'),title:'download-cache',userNamed:true});
Object.assign(task,{status:'failed',kind:'file',resumeIdentity:true,downloaded:reusedBytes,total,
  error:'下载链接的临时授权已过期（403）。已有缓存已保留，请从原下载网页重新获取地址，再使用「替换链接并继续」。'});
store.saveTask(task);store.close();
const cache=ownedWorkDir(task.cacheRoot,task.id),dir=path.join(cache,'source/input.bin.ranges');
await fs.mkdir(dir,{recursive:true});
await fs.writeFile(path.join(dir,'manifest.json'),JSON.stringify({version:2,identity:JSON.stringify({url:url('old'),total,validator:'"same-file"'}),chunkSize:block,done:[0]}));
for(let i=0;i<offsets.length;i++)await fs.writeFile(path.join(dir,`${i}.part`),payload.subarray(i*block,i*block+offsets[i]));
let app;const report={passed:false,checks:[],bytes:0,reusedBytes,bridgedBytes:plan.bridgedBytes,liveAzureDownload:false};
try{
  const catalog=JSON.parse(await fs.readFile(path.join(workspace,'electron/component-catalog.json'),'utf8'));
  const components=new Components(path.join(path.dirname(executable),'resources/engines'),
    path.join(workspace,'.runtime/release-components'),path.join(root,'components'),catalog);
  assert.equal((await components.repair(null)).complete,true);
  app=await _electron.launch({executablePath:executable,args:[],env:{...process.env,NUVYLEN_DATA_DIR:root,NUVYLEN_DEV_URL:''},timeout:45000});
  const page=await app.firstWindow();
  await page.getByRole('heading',{name:'开始之前，请阅读使用声明'}).waitFor();
  await page.getByRole('region',{name:'使用声明全文'}).evaluate(el=>el.scrollTop=el.scrollHeight);
  await page.getByRole('checkbox',{name:'我已阅读并同意使用声明'}).check();
  await page.getByRole('button',{name:'同意并开始使用',exact:true}).click();
  await page.getByRole('heading',{name:'下载',exact:true}).waitFor();
  await app.evaluate(async({session},{total})=>{
    const dns=process.getBuiltinModule('node:dns/promises');
    const lookup=dns.lookup.bind(dns);
    dns.lookup=async(host,options)=>host==='fixture.blob.core.windows.net'?
      [{address:'93.184.216.34',family:4}]:lookup(host,options);
    const data=Buffer.alloc(total);for(let i=0;i<total;i++)data[i]=(i*7+17)%251;
    globalThis.signedFixture={wire:0,requests:0,rejected:0,expiresAt:0};
    const fixtureSession=session.fromPartition('download-system-proxy');
    fixtureSession.resolveProxy=async()=> 'PROXY fixture:9';
    fixtureSession.fetch=async(input,options)=>{
      if(new URL(input).hostname!=='fixture.blob.core.windows.net')throw new Error('Unexpected fixture request');
      const range=new Headers(options.headers).get('range');
      if(!range)return new Response(data,{headers:{'Content-Length':total,ETag:'"same-file"','Content-Type':'application/zip'}});
      const match=range.match(/^bytes=(\d+)-(\d+)$/),start=Number(match[1]),end=Number(match[2]);
      if(end>0){
        const metrics=globalThis.signedFixture;
        if(!metrics.expiresAt)metrics.expiresAt=Date.now()+150;
        if(Date.now()>=metrics.expiresAt){
          metrics.rejected++;return new Response('',{status:403,headers:{Date:'Wed, 02 Dec 2026 09:13:22 GMT'}});
        }
        metrics.wire+=end-start+1;metrics.requests++;
      }
      let at=start,timer;
      const body=new ReadableStream({start(controller){
        const send=()=>{
          const next=Math.min(end+1,at+256*1024);controller.enqueue(data.subarray(at,next));at=next;
          if(at>end)controller.close();else timer=setTimeout(send,25);
        };timer=setTimeout(send,end===0?0:25);
      },cancel(){clearTimeout(timer);}});
      return new Response(body,{status:206,headers:{
        'Content-Length':end-start+1,'Content-Range':`bytes ${start}-${end}/${total}`,ETag:'"same-file"'}});
    };
  },{total});
  await page.getByRole('button',{name:'查看原因',exact:true}).click();
  await page.getByRole('heading',{name:'下载链接已过期',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'补充来源页',exact:true}).count(),0);
  await page.getByRole('button',{name:'替换链接',exact:true}).click();
  await page.getByRole('textbox',{name:'新的资源链接',exact:true}).fill(url('new'));
  await page.screenshot({path:path.join(workspace,'test-results/packaged-signed-recovery.png')});
  await page.getByRole('button',{name:'保存并重试',exact:true}).click();
  let finished;const deadline=performance.now()+30000;
  do{
    const snapshot=(await page.evaluate(()=>window.desktop.snapshot())).value;
    assert.equal(snapshot.tasks.length,1);
    finished=snapshot.tasks[0];
    if(['completed','failed'].includes(finished.status)&&finished.url===url('new'))break;
    await new Promise(resolve=>setTimeout(resolve,100));
  }while(performance.now()<deadline);
  assert.equal(finished.status,'completed',finished.error);
  assert.equal(finished.id,task.id);
  const bytes=await fs.readFile(finished.outputPath);
  assert.equal(bytes.length,total);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),createHash('sha256').update(payload).digest('hex'));
  const metrics=await app.evaluate(()=>globalThis.signedFixture);
  assert.equal(metrics.wire,total-reusedBytes+plan.bridgedBytes);assert.ok(metrics.requests<=4);
  assert.equal(metrics.rejected,0);assert.ok(Date.now()>metrics.expiresAt);
  report.bytes=bytes.length;report.requestedBytes=metrics.wire;report.requests=metrics.requests;
  report.checks.push('packaged expiry dialog offers link replacement without video-source advice');
  report.checks.push('actual renderer, IPC and download engine resume scattered cache with bounded bridge traffic');
  report.checks.push('all ranges are admitted before simulated expiry and finish after expiry without late requests');
  report.checks.push('final file length and SHA256 match the deterministic fixture');
  const exited=new Promise(resolve=>app.process().once('exit',resolve));
  await page.evaluate(()=>window.desktop.quitApp());await exited;app=null;
  await assert.rejects(fs.stat(cache),{code:'ENOENT'});
  report.checks.push('successful lifecycle removes only the completed fixture cache');
  report.passed=true;console.log(JSON.stringify(report,null,2));
}catch(error){report.error=error.stack;throw error;}
finally{
  if(app)await app.close();
  await fs.mkdir(path.join(workspace,'test-results'),{recursive:true});
  await fs.writeFile(path.join(workspace,'test-results/packaged-signed-recovery.json'),JSON.stringify(report,null,2)+'\n');
  if(path.dirname(root)!==path.join(workspace,'.runtime')||!path.basename(root).startsWith('Nuvylen-signed-recovery-'))
    throw new Error('Unexpected test profile.');
  await fs.rm(root,{recursive:true,force:true,maxRetries:5});
}
