import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const root=path.resolve(import.meta.dirname,'..');
const manifest=JSON.parse(await fs.readFile(path.join(root,'licenses/source-manifest.json'),'utf8'));
const dest=path.join(root,'.runtime/third-party-sources');
await fs.mkdir(dest,{recursive:true});
for(const item of manifest.archives){
  if(!/^(?:prepared-upstream\/)?[\w.-]+\.(tar\.gz|zip)$/.test(item.file)||
    !/^[a-f0-9]{64}$/.test(item.sha256)||!Number.isSafeInteger(item.size)||item.size<=0||item.size>100*1024*1024)
    throw new Error('Invalid source archive record.');
  const url=new URL(item.url);
  if(url.protocol!=='https:'||url.hostname!=='codeload.github.com'||url.username||url.password)throw new Error('Untrusted source host.');
  const file=path.join(dest,item.file);
  for(const candidate of new Set([dest,path.dirname(file),file])){
    const info=await fs.lstat(candidate).catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
    if(info?.isSymbolicLink())throw new Error('Linked source collection paths are not supported.');
  }
  await fs.mkdir(path.dirname(file),{recursive:true});
  let data;try{data=await fs.readFile(file);}catch(error){if(error.code!=='ENOENT')throw error;}
  if(!data){
    const response=await fetch(url,{signal:AbortSignal.timeout(120000)});
    if(!response.ok||!response.body)throw new Error(`Source download failed: HTTP ${response.status}`);
    const chunks=[];let size=0;
    for await(const chunk of response.body){size+=chunk.length;if(size>item.size)throw new Error('Source archive size exceeded.');chunks.push(chunk);}
    data=Buffer.concat(chunks);
  }
  if(data.length!==item.size||createHash('sha256').update(data).digest('hex')!==item.sha256)throw new Error(`Source checksum mismatch: ${item.name}`);
  await fs.writeFile(file,data);
  console.log(`Verified source: ${item.name}`);
}
console.log('This command collects core/recipe archives only. For the complete local source delivery and verification, see distribution/ffmpeg/README.md; this command does not approve release.');
