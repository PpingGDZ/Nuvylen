import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const root=path.resolve(import.meta.dirname,'..');
const json=async file=>JSON.parse(await fs.readFile(path.join(root,file),'utf8'));
const optionalJson=async file=>{try{return await json(file);}catch{return null;}};
const pkg=await json('package.json'),config=await json('electron/release-config.json');
const catalog=await json('electron/component-catalog.json');
const componentsRepository=config.componentsRepository??config.githubRepository;
const blockers=[],warnings=[];
if(pkg.license==='UNLICENSED'||!await fs.access(path.join(root,'LICENSE')).then(()=>true,()=>false))
  blockers.push('应用自身的开源许可证和署名尚未确定。');
if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(config.githubRepository))
  blockers.push('尚未配置真实 GitHub 仓库，在线组件安装与版本检查未验收。');
else{
  const online=await optionalJson('test-results/online-release-verification.json');
  if(!online?.passed||online.repository!==config.githubRepository||
    (online.componentsRepository??online.repository)!==componentsRepository||
    online.componentVersion!==catalog.version||online.version!==pkg.version)
    blockers.push('当前仓库和组件清单尚无匹配的真实在线安装与版本检查验收记录。');
}
const sources=await json('licenses/source-manifest.json');
let sourceDelivery;
try{
  if(sources.status!=='prepared-locally')throw new Error('Local source delivery is not prepared.');
  const sourceFolder='release/ffmpeg-source-44902425207';
  sourceDelivery=await json(`${sourceFolder}/SOURCE_DELIVERY.json`);
  const required=['licenses/source-manifest.json','electron/component-catalog.json',
    'resources/engines/manifest.json','distribution/ffmpeg/LICENSE_REVIEW.json',
    'scripts/prepare-ffmpeg-delivery.py','scripts/verify-ffmpeg-delivery.py'];
  if(required.some(file=>!sourceDelivery.inputSha256?.[file]))throw new Error('Missing source input bindings.');
  for(const [file,expected]of Object.entries(sourceDelivery.inputSha256)){
    const target=path.resolve(root,file),relative=path.relative(root,target);
    if(relative.startsWith('..')||path.isAbsolute(relative)||!/^[a-f0-9]{64}$/.test(expected))
      throw new Error('Invalid source input binding.');
    if((await fs.lstat(target)).isSymbolicLink()||
      createHash('sha256').update(await fs.readFile(target)).digest('hex')!==expected)
      throw new Error('Source preparation input changed.');
  }
  const verification=spawnSync('python',[path.join(root,'scripts/verify-ffmpeg-delivery.py'),path.join(root,sourceFolder)],
    {encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:1024*1024});
  if(verification.status!==0||!JSON.parse(verification.stdout).passed)throw new Error('Source asset readback failed.');
}catch{
  sourceDelivery=null;
  blockers.push('FFmpeg 本地源码交付材料缺失、输入已变化或附件回读校验失败，需重新整理并校验。');
}
const onlineSources=await optionalJson('test-results/online-source-verification.json');
const sourceManifestHash=sourceDelivery?createHash('sha256').update(
  await fs.readFile(path.join(root,'release/ffmpeg-source-44902425207/SOURCE_DELIVERY.json'))).digest('hex'):null;
if(!sourceManifestHash||!onlineSources?.passed||!onlineSources.anonymousAccess||
  onlineSources.repository!==componentsRepository||onlineSources.componentVersion!==catalog.version||
  onlineSources.manifestSha256!==sourceManifestHash)
  blockers.push('对应组件的全部源码附件尚未完成真实匿名在线访问验收。');
const manifest=await json('resources/engines/manifest.json');
let reproduction;
try{reproduction=await json('test-results/native-reproducibility.json');}catch{}
if(!reproduction?.passed||reproduction.sha256!==manifest.patchedEngine.binarySha256)
  blockers.push('当前媒体引擎尚无匹配的干净重建校验记录。');
if(!Object.keys(manifest.patchedEngine.buildInputs||{}).length)
  blockers.push('当前媒体引擎缺少固定源码和构建输入的校验记录。');
for(const [file,expected]of Object.entries(manifest.patchedEngine.buildInputs||{})){
  try{if(createHash('sha256').update(await fs.readFile(path.join(root,file))).digest('hex')!==expected)
    blockers.push(`引擎源码/构建输入已变化，需重新验证：${file}`);}
  catch{blockers.push(`引擎构建输入缺失：${file}`);}
}
for(const file of ['test-results/media-integration.json','test-results/native-engine-security.json']){
  const test=await optionalJson(file);
  if(!test?.passed||test.engineSha256!==manifest.patchedEngine.binarySha256)
    blockers.push(`当前引擎尚无匹配的测试记录：${file}`);
}
const packaged=await optionalJson('test-results/package-verification.json');
let currentAsarHash;
try{currentAsarHash=createHash('sha256').update(await fs.readFile(path.join(root,`release/Nuvylen-${pkg.version}/resources/app.asar`))).digest('hex');}catch{}
if(!packaged?.passed||packaged.componentVersion!==catalog.version||!currentAsarHash||packaged.applicationAsarSha256!==currentAsarHash)
  blockers.push('当前本地成品与源码、组件及校验文件的核验尚未完成。');
if(!Object.keys(packaged?.inputSha256||{}).length)
  blockers.push('当前成品缺少覆盖源码和许可证的输入校验记录。');
else {
  const changed=[];
  for(const [file,expected]of Object.entries(packaged.inputSha256)){
    const target=path.resolve(root,file),relative=path.relative(root,target);
    if(relative.startsWith('..')||path.isAbsolute(relative)){changed.push('无效校验路径');continue;}
    try{
      if(createHash('sha256').update(await fs.readFile(target)).digest('hex')!==expected)changed.push(file);
    }catch{changed.push(file);}
  }
  if(changed.length)blockers.push(`成品核验后源码或许可证发生变化，需重新打包核验：${changed.slice(0,5).join('、')}${changed.length>5?' 等':''}`);
}
const cleanMachine=await optionalJson('test-results/clean-machine.json');
if(!cleanMachine?.passed||cleanMachine.version!==pkg.version||cleanMachine.componentVersion!==catalog.version||
  !currentAsarHash||cleanMachine.applicationAsarSha256!==currentAsarHash)
  blockers.push('尚未完成干净 Windows 机器上的首次使用、断网重试及升级验收。');
for(const file of catalog.files){
  try{
    const data=await fs.readFile(path.join(root,'resources/engines',file.name));
    if(data.length!==file.size||createHash('sha256').update(data).digest('hex')!==file.sha256)blockers.push(`组件与受信任清单不一致：${file.name}`);
  }catch{blockers.push(`组件缺失：${file.name}`);}
}
warnings.push('应用名称权利及公开反馈联系方式需要所有者确认。');
warnings.push('已选择未签名发行，无需购买证书；发布说明应如实提示 Windows 可能显示未知发布者或信誉提示。');
const result={version:pkg.version,ready:blockers.length===0,blockers,warnings};
await fs.mkdir(path.join(root,'test-results'),{recursive:true});
await fs.writeFile(path.join(root,'test-results/public-release-check.json'),JSON.stringify(result,null,2));
console.log(JSON.stringify(result,null,2));
if(!result.ready&&!process.argv.includes('--local'))process.exitCode=1;
