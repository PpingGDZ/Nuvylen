import {mkdir,writeFile,readFile,cp,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {buildNativeEngine} from './build-native-engine.mjs';

const root=path.resolve(import.meta.dirname,'..');
const dest=path.join(root,'resources/engines');
const downloads=path.join(root,'.runtime/downloads');
const manifestPath=path.join(dest,'manifest.json');
await mkdir(dest,{recursive:true});
await mkdir(downloads,{recursive:true});

const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
const assets=[
  {name:'FFmpeg',file:'ffmpeg-20261121.zip',url:'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-11-21-12-37/ffmpeg-n9.0.2-61-gd59078794d-win64-lgpl-shared-9.0.zip',sha256:'499fa5e468f9ea6a4d38647f81f9ca4a9ac33655f30faf54b7a800ca9f4d6e5f',source:'https://github.com/BtbN/FFmpeg-Builds'},
];
function hash(data){return createHash('sha256').update(data).digest('hex');}
function run(command,args,options={}){
  const result=spawnSync(command,args,{windowsHide:true,encoding:'utf8',...options});
  if(result.status!==0)throw new Error(result.stderr||result.stdout||`${command} failed (${result.status})`);
  return result.stdout.trim();
}
async function archive(asset){
  const file=path.join(downloads,asset.file);
  let data;try{data=await readFile(file);}catch{}
  if(!data){
    console.log(`Downloading pinned ${asset.name} build...`);
    const response=await fetch(asset.url,{signal:AbortSignal.timeout(10*60*1000)});
    if(!response.ok)throw new Error(`${asset.name}: HTTP ${response.status}`);
    data=Buffer.from(await response.arrayBuffer());
    await writeFile(file,data,{flag:'wx'}).catch(async error=>{if(error.code!=='EEXIST')throw error;await writeFile(file,data);});
  }
  if(hash(data)!==asset.sha256)throw new Error(`${asset.name} archive checksum mismatch; the pinned asset was not modified.`);
  return file;
}
async function ensureFfmpeg(){
  const required=['ffmpeg.exe','ffprobe.exe','avcodec-63.dll','avdevice-63.dll','avfilter-12.dll','avformat-63.dll','avutil-61.dll','swresample-7.dll','swscale-10.dll'];
  const catalog=JSON.parse(await readFile(path.join(root,'electron/component-catalog.json'),'utf8'));
  const missing=[];for(const name of required)try{const data=await readFile(path.join(dest,name));if(hash(data)!==catalog.files.find(file=>file.name===name)?.sha256)missing.push(name);}catch{missing.push(name);}
  if(!missing.length){console.log('Pinned FFmpeg build already present.');return;}
  const asset=assets[0],file=await archive(asset),unpack=path.join(downloads,'ffmpeg-pinned');
  await mkdir(unpack,{recursive:true});
  run('tar.exe',['-xf',file,'-C',unpack]);
  const folders=(await readdir(unpack,{withFileTypes:true})).filter(item=>item.isDirectory());
  const base=path.join(unpack,folders[0]?.name||'');
  if(!folders.length)throw new Error('Pinned FFmpeg archive has an unexpected layout.');
  for(const name of required){
    const data=await readFile(path.join(base,'bin',name));
    if(hash(data)!==catalog.files.find(file=>file.name===name)?.sha256)throw new Error(`Pinned FFmpeg file ${name} checksum mismatch.`);
  }
  for(const name of required)await cp(path.join(base,'bin',name),path.join(dest,name));
  await cp(base,path.join(root,'licenses/ffmpeg-distribution'),{recursive:true,filter:source=>!source.split(path.sep).includes('bin')});
  console.log('Pinned FFmpeg files and accompanying distribution notices installed.');
}
async function ensurePatchedRe(){
  const current=path.join(dest,'N_m3u8DL-RE.exe');
  let currentVerified=false;
  try{
    const data=await readFile(current);
    currentVerified=hash(data)===manifest.patchedEngine?.binarySha256;
    if(currentVerified&&process.env.NUVYLEN_FORCE_ENGINE_REBUILD!=='1'){console.log('Patched N_m3u8DL-RE already present and verified.');return;}
  }catch{}

  const result=await buildNativeEngine();
  if(result.sha256!==manifest.patchedEngine.binarySha256)
    throw new Error(`Source candidate ${result.sha256} differs from the reviewed engine. The existing engine was kept; review the candidate before changing trust metadata.`);
  if(!currentVerified)await cp(result.output,current);
  console.log('Patched N_m3u8DL-RE clean source build verified.');
}

await ensureFfmpeg();
await ensurePatchedRe();
manifest.assets=assets.map(asset=>({name:asset.name,file:asset.file,url:asset.url,sha256:asset.sha256,license:asset.name==='FFmpeg'?'LGPL build (see bundled license)':'MIT',source:asset.source}));
await writeFile(manifestPath,JSON.stringify(manifest,null,2)+'\n');
console.log('Pinned engine setup complete.');
