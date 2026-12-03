import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import {spawn,spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const root=await fs.mkdtemp(path.resolve('.runtime/Nuvylen-policy-'));
const project=path.resolve('native/tests/PolicyChecks.csproj');
const build=spawnSync('dotnet',['build',project,'-c','Release','-p:BaseIntermediateOutputPath='+path.join(root,'obj')+path.sep],{encoding:'utf8',windowsHide:true});
assert.equal(build.status,0,build.stdout+build.stderr);
const dll=path.resolve('.runtime/native-policy-tests/bin/Release/net10.0/PolicyChecks.dll');
assert.equal(spawnSync('dotnet',[dll,'certificate',root],{windowsHide:true}).status,0);
const checks=[];
function run(args,env={}){
  return new Promise((resolve,reject)=>{
    const proc=spawn('dotnet',[dll,...args],{windowsHide:true,env:{...process.env,NUVYLEN_NETWORK_POLICY:'1',NUVYLEN_ALLOW_LOCAL_NETWORK:'1',...env}});
    let out='',err='';proc.stdout.on('data',c=>out+=c);proc.stderr.on('data',c=>err+=c);
    proc.on('error',reject);proc.on('close',code=>{try{resolve({code,...JSON.parse(out)});}catch{reject(new Error(out+err));}});
  });
}
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(`http://127.0.0.1:${server.address().port}`)));
const echo=http.createServer((req,res)=>res.end(JSON.stringify(req.headers)));
const target=await listen(echo);let origin;
const gateway=http.createServer((req,res)=>{
  if(req.url==='/redirect')res.writeHead(302,{Location:target+'/echo'});
  else if(req.url==='/loop')res.writeHead(302,{Location:origin+'/loop'});
  else if(req.url==='/file')res.writeHead(302,{Location:'file:///C:/Windows/win.ini'});
  else return res.end(JSON.stringify(req.headers));
  res.end();
});
origin=await listen(gateway);
const secure=https.createServer({key:await fs.readFile(path.join(root,'key.pem')),cert:await fs.readFile(path.join(root,'cert.pem'))},(_req,res)=>res.end('must not be trusted'));
await listen(secure);
const headers={Cookie:'fixture cookie',Authorization:'Bearer fixture','X-Private-Token':'fixture token',Referer:'https://source.example/',Host:'wrong.invalid','Proxy-Authorization':'fixture proxy'};
const env={NUVYLEN_REQUEST_ORIGIN:origin,NUVYLEN_REQUEST_HEADERS:JSON.stringify(headers)};
try{
  const same=await run(['fetch',origin+'/same'],env);
  assert.equal(same.code,0,same.error);const sameHeaders=JSON.parse(same.body);
  assert.equal(sameHeaders.cookie,headers.Cookie);assert.equal(sameHeaders.authorization,headers.Authorization);
  assert.notEqual(sameHeaders.host,headers.Host);assert.equal(sameHeaders['proxy-authorization'],undefined);
  const cross=await run(['fetch',origin+'/redirect'],env);
  assert.equal(cross.code,0,cross.error);const crossHeaders=JSON.parse(cross.body);
  for(const key of ['cookie','authorization','x-private-token','proxy-authorization'])assert.equal(crossHeaders[key],undefined);
  assert.equal(crossHeaders.referer,headers.Referer);checks.push('same-origin authorization retained; redirects strip credentials and custom secrets');
  for(const endpoint of ['/loop','/file']){
    const blocked=await run(['fetch',origin+endpoint],env);assert.equal(blocked.code,2);assert.match(blocked.error,/NUVYLEN_POLICY/);
  }
  checks.push('redirect loops and file-protocol redirects blocked');
  const local=await run(['fetch',origin+'/same'],{...env,NUVYLEN_ALLOW_LOCAL_NETWORK:'0'});
  assert.equal(local.code,2);assert.match(local.error,/NUVYLEN_POLICY/);checks.push('local access denied unless explicitly enabled');
  const downgrade=await run(['fetch',origin+'/same'],{...env,NUVYLEN_REQUEST_ORIGIN:'https://secure.example'});
  assert.equal(downgrade.code,2);assert.match(downgrade.error,/downgrade/);checks.push('HTTPS downgrade denied');
  const tls=await run(['fetch',`https://127.0.0.1:${secure.address().port}/`],{NUVYLEN_REQUEST_ORIGIN:`https://127.0.0.1:${secure.address().port}`});
  assert.equal(tls.code,2);assert.match(tls.error,/SSL|certificate|trust|AuthenticationException/i);checks.push('untrusted HTTPS certificate rejected');
  const classified=await run(['addresses','127.0.0.1','::ffff:127.0.0.1','198.18.0.1','2001:db8::1','8.8.8.8','2606:4700:4700::1111']);
  assert.deepEqual(Object.values(classified).filter(v=>v&&typeof v==='object').map(v=>v.allowed),[false,false,false,false,true,true]);
  checks.push('native address classifier covers IPv4, mapped IPv6 and reserved ranges');
  await fs.mkdir('test-results',{recursive:true});
  await fs.writeFile('test-results/native-network-policy.json',JSON.stringify({passed:true,checks},null,2));
  console.log(checks.join('\n'));
}finally{
  await Promise.all([gateway,echo,secure].map(server=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);})));
  if(path.dirname(root)===path.resolve('.runtime')&&path.basename(root).startsWith('Nuvylen-policy-'))await fs.rm(root,{recursive:true,force:true});
}
