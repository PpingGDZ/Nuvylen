import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';

const root=path.resolve(import.meta.dirname,'..');
const source=path.join(root,'resources/engines');
const output=path.join(root,'.runtime/release-components');
const hash=data=>createHash('sha256').update(data).digest('hex');
const manifest=JSON.parse(await fs.readFile(path.join(source,'manifest.json'),'utf8'));
const reviewed=JSON.parse(await fs.readFile(path.join(root,'electron/component-catalog.json'),'utf8'));
if(process.argv.slice(2).some(arg=>arg!=='--notices-only'))throw new Error('Supported option: --notices-only.');
const noticesOnly=process.argv.includes('--notices-only');
const names=reviewed.files.map(item=>item.name).sort();
if(!names.includes('N_m3u8DL-RE.exe')||!names.includes('ffmpeg.exe')||!names.includes('ffprobe.exe'))throw new Error('Required Nuvylen components are missing; run npm run engines:setup first.');
const files=[];
await fs.mkdir(output,{recursive:true});
for(const name of noticesOnly?[]:names){
 const data=await fs.readFile(path.join(source,name)),packed=gzipSync(data,{level:9,mtime:0});
 if(name==='N_m3u8DL-RE.exe'&&hash(data)!==manifest.patchedEngine.binarySha256)throw new Error('Patched media engine checksum mismatch.');
 const known=reviewed.files.find(item=>item.name===name);
 if(hash(data)!==known.sha256)throw new Error(`Component ${name} differs from the reviewed build.`);
 files.push({name,size:data.length,sha256:hash(data),packedSize:packed.length,packedSha256:hash(packed)});
 await fs.writeFile(path.join(output,name+'.gz'),packed);
}
const version=noticesOnly?reviewed.version:hash(JSON.stringify(files));
const catalog={version,files};
const prefix=`Nuvylen-components-${version.slice(0,12)}-`;
for(const item of files)await fs.rename(path.join(output,item.name+'.gz'),path.join(output,`${prefix}${item.name}.gz`));
for(const name of noticesOnly?[]:await fs.readdir(output)){
 if(/^Nuvylen-components-[a-f0-9]{12}-[\w.-]+\.(?:exe|dll)\.gz$/.test(name)&&!files.some(item=>name===`${prefix}${item.name}.gz`))await fs.unlink(path.join(output,name));
}
if(!noticesOnly)await fs.writeFile(path.join(root,'electron/component-catalog.json'),JSON.stringify(catalog,null,2)+'\n');
for(const file of ['licenses/ffmpeg-dependencies/THIRD_PARTY_NOTICES.txt','licenses/ffmpeg-dependencies/SOURCE_ACCESS.md',
  'licenses/ffmpeg-dependencies/LICENSE_SELECTIONS.json'])await fs.access(path.join(root,file));
const noticeAsset=path.join(output,`${prefix}licenses.zip`);
const exclusions=['include','lib','presets'].map(name=>`--exclude=licenses/ffmpeg-distribution/${name}`);
const result=spawnSync('tar.exe',['-a','-cf',noticeAsset,...exclusions,'-C',root,'LICENSE','THIRD_PARTY_NOTICES.md','licenses'],
  {encoding:'utf8',windowsHide:true});
if(result.status!==0)throw new Error(result.stderr||'Component notices archiving failed.');
console.log(`Prepared ${noticesOnly?'notices only':`${files.length} verified components and notices`} in ${output}`);
