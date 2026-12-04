import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const root=path.resolve(import.meta.dirname,'..');
const pkg=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));
const args=process.argv.slice(2);
if(args.some(arg=>!['--preview','--stage-only'].includes(arg)))throw new Error('Supported options: --preview, --stage-only.');
const preview=process.argv.includes('--preview');
const stageOnly=process.argv.includes('--stage-only');
if(!preview&&(pkg.license==='UNLICENSED'||!await fs.access(path.join(root,'LICENSE')).then(()=>true,()=>false)))
  throw new Error('The owner must select the public license before creating a public source archive. Use --preview for local review.');
const rootFiles=['package.json','package-lock.json','README.md','README.en.md','THIRD_PARTY_NOTICES.md','SECURITY.md','CONTRIBUTING.md',
  '.gitignore','index.html','tsconfig.json','vite.config.ts','LICENSE','本地发布验收.md','LOCALIZATION.md'];
const publicDocs=['docs/PUBLISHING.md','docs/assets/README.md',
  ...['releases','guide'].flatMap(view=>['zh-Hans','en'].map(locale=>`docs/assets/${view}.${locale}.svg`)),
  ...['downloads','completed','settings'].flatMap(view=>['zh-Hans','en'].map(locale=>`docs/assets/${view}.${locale}.png`)),
  '.github/ISSUE_TEMPLATE/bug_report.yml','.github/ISSUE_TEMPLATE/feature_request.yml'];
const scriptNames=new Set(['dev.mjs','setup-engines.mjs','build-native-engine.mjs','package-component-assets.mjs',
  'package-folder.mjs','electron-builder-lite.cjs','prepare-source.mjs','check-release.mjs','verify-local-package.mjs','collect-third-party-sources.mjs','verify-ffmpeg-provenance.mjs','inspect-source-cache.py','review-ffmpeg-sources.py',
  'prepare-ffmpeg-evidence.py','verify-cached-git.py','verify-ffmpeg-vendor.py','verify-ffmpeg-svn.py','verify-ffmpeg-tags.py','verify-ffmpeg-prepared.py','verify-ffmpeg-submodules.py','verify-ffmpeg-build-state.py','verify-ffmpeg-build-cache.py','verify-ffmpeg-rust-notices.py','verify-ffmpeg-scope.py','verify-ffmpeg-generated.py','verify-ffmpeg-final-build.py','verify-ffmpeg-rust-runtime.py',
  'prepare-ffmpeg-delivery.py','verify-ffmpeg-delivery.py','after-pack.cjs','brand-assets.mjs','brand-executable.mjs','download-artifact.mjs','installer.nsh','installer-languages.nsh','sync-installer-languages.mjs','capture-project-docs.mjs',
  'test-ui.mjs','test-i18n-ui.mjs','test-i18n-desktop.mjs','test-updates-ui.mjs','test-updates-desktop.mjs','test-source-pages-desktop.mjs','test-native-policy.mjs','test-native-engine-security.mjs','test-system-tunnel.mjs','test-packaged-system-tunnel.mjs','test-signed-link-recovery.mjs','test-component-setup.mjs','test-bundled-first-run.mjs','test-components-online.mjs','test-installer.mjs','test-desktop-preferences.mjs','test-legacy-migration.mjs','test-release-artifacts.mjs']);
const files=[];
const actualRoot=await fs.realpath(root);
async function checkedFile(file){
  const target=path.resolve(root,file),relative=path.relative(root,target);
  if(relative.startsWith('..')||path.isAbsolute(relative))throw new Error(`Source path escapes workspace: ${file}`);
  if(!(await fs.lstat(target)).isFile())throw new Error(`Source file must be a regular file: ${file}`);
  const resolved=await fs.realpath(target),inside=path.relative(actualRoot,resolved);
  if(inside.startsWith('..')||path.isAbsolute(inside))throw new Error(`Source path escapes workspace: ${file}`);
  return target;
}
async function walk(dir){
  for(const item of await fs.readdir(path.join(root,dir),{withFileTypes:true})){
    if(item.isSymbolicLink())throw new Error(`Source symlinks are not supported: ${dir}/${item.name}`);
    const relative=path.posix.join(dir,item.name);
    if(item.isDirectory()){
      if(['node_modules','__pycache__'].includes(item.name))continue;
      // Reviewed notice paths can contain "lib" or "include". Their original
      // hierarchy must survive; binary/source archives have a separate channel.
      const reviewedEvidence=relative.startsWith('distribution/ffmpeg/');
      if(['obj','bin','include','lib','presets'].includes(item.name)&&!reviewedEvidence)continue;
      await walk(relative);
    }else{
      if(dir==='scripts'&&!scriptNames.has(item.name))continue;
      if(dir==='tests'&&!/\.test\.mjs$|^media\.integration\.mjs$|^ffmpeg_(?:scope|generated|final_build|delivery)_test\.py$/.test(item.name))continue;
      if(dir==='patches'&&item.name!=='re-nuvylen.patch')continue;
      const reviewedLibraryNotice=relative.startsWith('distribution/ffmpeg/notice-candidates/')&&item.name==='COPYING.LIB';
      if(/\.(?:exe|dll|a|lib|o|obj|rlib|bc|sqlite|db|log|m4s|zip|gz|xz|tar|7z|crate|dockerbuild|pdb|nupkg|pyc|pyo)$/i.test(item.name)&&!reviewedLibraryNotice)continue;
      files.push(relative);
    }
  }
}
for(const file of [...rootFiles,...publicDocs]){
  try{await fs.lstat(path.join(root,file));await checkedFile(file);files.push(file);}
  catch(error){if(error.code!=='ENOENT')throw error;}
}
for(const dir of ['electron','shared','src','native','patches','scripts','tests','licenses'])await walk(dir);
if(await fs.access(path.join(root,'distribution/ffmpeg/SOURCE_INDEX.json')).then(()=>true,()=>false))
  await walk('distribution/ffmpeg');
files.push('resources/engines/manifest.json');
files.sort();
const stage=await fs.mkdtemp(path.join(root,'.runtime/Nuvylen-source-'));
const folder=path.join(stage,`Nuvylen-${pkg.version}-source`);
const inventory=[];
let keepStage=false;
try{
  for(const file of files){
    const data=await fs.readFile(await checkedFile(file));
    if(!/\.(?:png|ico)$/i.test(file)){
      const text=data.toString('utf8');
      const home=process.env.USERPROFILE?.replaceAll('\\','/');
      const normalized=text.replaceAll('\\\\','/').replaceAll('\\','/');
      if(home&&normalized.toLowerCase().includes(home.toLowerCase()))throw new Error(`Personal user path in ${file}`);
      if(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|github_pat_[A-Za-z0-9_]{20,}|ghp_[A-Za-z0-9]{30,}/.test(text))
        throw new Error(`Potential secret in ${file}`);
    }
    const target=path.join(folder,file);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,data);
    inventory.push({file,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')});
  }
  const inventoryData=JSON.stringify({preview,license:pkg.license,files:inventory},null,2);
  await fs.writeFile(path.join(folder,'SOURCE_INVENTORY.json'),inventoryData);
  await fs.mkdir(path.join(root,'test-results'),{recursive:true});
  if(stageOnly){
    await fs.writeFile(path.join(root,'test-results/source-repository-staging.json'),JSON.stringify({
      preview,version:pkg.version,folder,count:inventory.length,
      inventorySha256:createHash('sha256').update(inventoryData).digest('hex'),uploaded:false
    },null,2)+'\n');
    keepStage=true;
    console.log(`Prepared independent source staging: ${folder}; ${inventory.length} files, privacy scan passed; nothing uploaded.`);
  }else{
  await fs.mkdir(path.join(root,'release'),{recursive:true});
  const name=`Nuvylen-${pkg.version}-source${preview?'-preview':''}.zip`,output=path.join(root,'release',name);
  const result=spawnSync('tar.exe',['-a','--options','zip:hdrcharset=UTF-8','-cf',output,'-C',stage,path.basename(folder)],{encoding:'utf8',windowsHide:true});
  if(result.status!==0)throw new Error(result.stderr||'Source archiving failed.');
  await fs.mkdir(path.join(root,'test-results'),{recursive:true});
  const digest=createHash('sha256').update(await fs.readFile(output)).digest('hex');
  await fs.writeFile(path.join(root,'test-results/source-package.json'),JSON.stringify({preview,output,count:inventory.length,
    bytes:(await fs.stat(output)).size,sha256:digest},null,2));
  const sumsFile=path.join(root,'release/SHA256SUMS.txt');
  let sums=[];try{sums=(await fs.readFile(sumsFile,'utf8')).split(/\r?\n/).filter(Boolean);}catch(error){if(error.code!=='ENOENT')throw error;}
  sums=sums.filter(line=>!line.endsWith(`  ${name}`));
  sums.push(`${digest}  ${name}`);
  await fs.writeFile(sumsFile,sums.sort().join('\r\n')+'\r\n');
  console.log(`Prepared ${preview?'local preview':'public source'}: ${output}; ${inventory.length} files, privacy scan passed.`);
  }
}finally{
  if(path.dirname(stage)!==path.join(root,'.runtime')||!path.basename(stage).startsWith('Nuvylen-source-'))throw new Error('Unexpected source staging path.');
  if(!keepStage)await fs.rm(stage,{recursive:true,force:true,maxRetries:5});
}
