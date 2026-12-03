import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const root=await fs.mkdtemp(path.resolve('.runtime/Nuvylen-native-security-'));
const binary=path.resolve(process.env.NUVYLEN_TEST_ENGINE||'.runtime/Nuvylen-engine-from-source.exe');
const segment=await fs.readFile('.runtime/media-test/fixture/segment00.ts');
const requests=[];let origin,other;
const playlist=uri=>`#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\n${uri}\n#EXT-X-ENDLIST\n`;
const peer=http.createServer((req,res)=>{requests.push({origin:'peer',headers:req.headers});res.end(segment);});
const main=http.createServer((req,res)=>{
  requests.push({origin:'main',path:req.url,headers:req.headers});
  if(req.url==='/cross.m3u8')return res.end(playlist('/redirect.ts'));
  if(req.url==='/redirect.ts'){res.writeHead(302,{Location:other+'/segment.ts'});return res.end();}
  if(req.url==='/file.m3u8')return res.end(playlist(new URL('file:///C:/not-a-real-nuvylen-file.ts').href));
  if(req.url==='/loop.m3u8'){res.writeHead(302,{Location:origin+'/loop.m3u8'});return res.end();}
  res.writeHead(404);res.end();
});
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(`http://127.0.0.1:${server.address().port}`)));
other=await listen(peer);origin=await listen(main);
async function execute(name,allowLocal=true){
  const folder=path.join(root,name);await fs.mkdir(folder,{recursive:true});
  const args=['https://nuvylen.invalid/','--tmp-dir',folder,'--save-dir',folder,'--save-name','verified',
    '--auto-select','--binary-merge','true','--no-log','--no-ansi-color','--disable-update-check',
    '--download-retry-count','0','--http-request-timeout','3','--use-system-proxy','false',
    '--ffmpeg-binary-path',path.resolve('resources/engines/ffmpeg.exe')];
  return new Promise((resolve,reject)=>{
    const proc=spawn(binary,args,{windowsHide:true,env:{...process.env,NUVYLEN_NETWORK_POLICY:'1',
      NUVYLEN_ALLOW_LOCAL_NETWORK:allowLocal?'1':'0',NUVYLEN_REQUEST_INPUT:`${origin}/${name}.m3u8`,
      NUVYLEN_REQUEST_ORIGIN:origin,NUVYLEN_REQUEST_HEADERS:JSON.stringify({Cookie:'fixture-only',Authorization:'Bearer fixture','X-Private-Token':'fixture-token'})}});
    let text='';const timer=setTimeout(()=>proc.kill(),20000);
    proc.stdout.on('data',data=>text+=data);proc.stderr.on('data',data=>text+=data);
    proc.on('error',error=>{clearTimeout(timer);reject(error);});
    proc.on('close',code=>{clearTimeout(timer);resolve({code,text});});
  });
}
const checks=[];
try{
  const cross=await execute('cross');assert.equal(cross.code,0,cross.text);
  const first=requests.find(r=>r.path==='/cross.m3u8');assert.equal(first.headers.cookie,'fixture-only');
  const peerRequests=requests.filter(r=>r.origin==='peer');assert.ok(peerRequests.length>0);
  for(const {headers}of peerRequests)for(const key of ['cookie','authorization','x-private-token'])assert.equal(headers[key],undefined);
  checks.push('real engine retains source credentials and strips them at a redirected segment');
  for(const name of ['file','loop']){
    const result=await execute(name);assert.notEqual(result.code,0,result.text);assert.match(result.text,/NUVYLEN_POLICY/);
  }
  checks.push('real engine blocks file segments and redirect loops before accessing them');
  const denied=await execute('cross',false);assert.notEqual(denied.code,0);assert.match(denied.text,/NUVYLEN_POLICY/);
  checks.push('real engine enforces disabled local-network access');
  await fs.writeFile('test-results/native-engine-security.json',JSON.stringify({passed:true,engineSha256:createHash('sha256').update(await fs.readFile(binary)).digest('hex'),checks},null,2));
  console.log(checks.join('\n'));
}finally{
  await Promise.all([main,peer].map(server=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);})));
  if(path.dirname(root)===path.resolve('.runtime')&&path.basename(root).startsWith('Nuvylen-native-security-'))
    await fs.rm(root,{recursive:true,force:true,maxRetries:5});
}
