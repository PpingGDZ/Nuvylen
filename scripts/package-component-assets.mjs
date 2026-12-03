import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';

const root=path.resolve(import.meta.dirname,'..');
const source=path.join(root,'resources/engines');
const output=path.join(root,'.runtime/release-components');
const hash=data=>createHash('sha256').update(data).digest('hex');
const manifest=JSON.parse(await fs.readFile(path.join(source,'manifest.json'),'utf8'));
const reviewed=JSON.parse(await fs.readFile(path.join(root,'electron/component-catalog.json'),'utf8'));
const names=reviewed.files.map(item=>item.name).sort();
if(!names.includes('N_m3u8DL-RE.exe')||!names.includes('ffmpeg.exe')||!names.includes('ffprobe.exe'))throw new Error('Required Nuvylen components are missing; run npm run engines:setup first.');
const files=[];
await fs.mkdir(output,{recursive:true});
for(const name of names){
 const data=await fs.readFile(path.join(source,name)),packed=gzipSync(data,{level:9,mtime:0});
 if(name==='N_m3u8DL-RE.exe'&&hash(data)!==manifest.patchedEngine.binarySha256)throw new Error('Patched media engine checksum mismatch.');
 const known=reviewed.files.find(item=>item.name===name);
 if(hash(data)!==known.sha256)throw new Error(`Component ${name} differs from the reviewed build.`);
 files.push({name,size:data.length,sha256:hash(data),packedSize:packed.length,packedSha256:hash(packed)});
 await fs.writeFile(path.join(output,name+'.gz'),packed);
}
const version=hash(JSON.stringify(files));
const catalog={version,files};
const prefix=`Nuvylen-components-${version.slice(0,12)}-`;
for(const item of files)await fs.rename(path.join(output,item.name+'.gz'),path.join(output,`${prefix}${item.name}.gz`));
for(const name of await fs.readdir(output)){
 if(/^Nuvylen-components-[a-f0-9]{12}-[\w.-]+\.(?:exe|dll)\.gz$/.test(name)&&!files.some(item=>name===`${prefix}${item.name}.gz`))await fs.unlink(path.join(output,name));
}
await fs.writeFile(path.join(root,'electron/component-catalog.json'),JSON.stringify(catalog,null,2)+'\n');
console.log(`Prepared ${files.length} independently verified release assets in ${output}`);
