import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const root=path.resolve(import.meta.dirname,'..');
const hash=data=>createHash('sha256').update(data).digest('hex');
function run(command,args,cwd){
  const result=spawnSync(command,args,{cwd,encoding:'utf8',windowsHide:true,maxBuffer:12*1024*1024});
  if(result.status!==0)throw new Error(`${command} failed.\n${result.stdout||''}\n${result.stderr||''}`);
  return result.stdout;
}
export async function buildNativeEngine(output=path.join(root,'.runtime/Nuvylen-engine-from-source.exe')){
  const provenance=JSON.parse(await fs.readFile(path.join(root,'resources/engines/manifest.json'),'utf8')).patchedEngine;
  const recipe=JSON.parse(await fs.readFile(path.join(root,'native/build.json'),'utf8'));
  const runtime=path.join(root,'.runtime'),downloads=path.join(runtime,'downloads');
  await fs.mkdir(downloads,{recursive:true});
  const sourceFile=path.join(downloads,'n-m3u8dl-re-source.zip');
  let archive;try{archive=await fs.readFile(sourceFile);}catch(error){if(error.code!=='ENOENT')throw error;}
  if(!archive){
    const url=new URL(provenance.sourceArchive);
    if(url.protocol!=='https:'||url.hostname!=='codeload.github.com'||url.username||url.password)throw new Error('Unexpected source host.');
    const response=await fetch(url,{signal:AbortSignal.timeout(120000)});
    if(!response.ok)throw new Error(`Source download failed: HTTP ${response.status}`);
    archive=Buffer.from(await response.arrayBuffer());
    await fs.writeFile(sourceFile,archive);
  }
  if(hash(archive)!==provenance.sourceSha256)throw new Error('Native source archive checksum mismatch.');
  const buildRoot=await fs.mkdtemp(path.join(runtime,'Nuvylen-engine-build-'));
  try{
    await fs.copyFile(path.join(root,'native/global.json'),path.join(buildRoot,'global.json'));
    const sdk=run('dotnet',['--version'],buildRoot).trim();
    const expected=JSON.parse(await fs.readFile(path.join(root,'native/global.json'),'utf8')).sdk.version;
    if(sdk!==expected)throw new Error(`Install the pinned .NET SDK ${expected}. Found ${sdk}.`);
    await fs.writeFile(path.join(buildRoot,'NuGet.Config'),'<configuration><packageSources><clear/><add key="nuget.org" value="https://api.nuget.org/v3/index.json"/></packageSources></configuration>');
    run('tar.exe',['-xf',sourceFile,'-C',buildRoot],root);
    const checkout=path.join(buildRoot,'N_m3u8DL-RE-0.6.0-beta');
    run('git',['init','--quiet'],checkout);
    run('git',['apply','--check',path.join(root,recipe.patch)],checkout);
    run('git',['apply',path.join(root,recipe.patch)],checkout);
    await fs.copyFile(path.join(root,recipe.policySource),path.join(checkout,'src/N_m3u8DL-RE.Common/Util/NuvylenNetworkPolicy.cs'));
    for(const project of ['N_m3u8DL-RE','N_m3u8DL-RE.Parser','N_m3u8DL-RE.Common'])
      await fs.copyFile(path.join(root,'native/locks',project,'packages.lock.json'),path.join(checkout,'src',project,'packages.lock.json'));
    const publish=path.join(buildRoot,'publish');
    const log=run('dotnet',['publish','src/N_m3u8DL-RE/N_m3u8DL-RE.csproj','-c','Release','-r',recipe.runtimeIdentifier,
      '--self-contained','true',`-p:RuntimeFrameworkVersion=${recipe.runtimeVersion}`,'-p:RestoreLockedMode=true',
      '-p:PublishAot=false','-p:PublishSingleFile=true','-p:IncludeNativeLibrariesForSelfExtract=true',
      '-p:EnableCompressionInSingleFile=true','-p:DebugType=None','-p:DebugSymbols=false',
      '-p:ContinuousIntegrationBuild=true','-p:IncludeSourceRevisionInInformationalVersion=false',
      `-p:PathMap=${checkout}=/src`,'-o',publish,'--verbosity','quiet'],checkout);
    await fs.writeFile(path.join(runtime,'native-engine-build.log'),log);
    const binary=await fs.readFile(path.join(publish,'N_m3u8DL-RE.exe'));
    await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,binary);
    const buildInputs={};
    for(const file of [recipe.patch,recipe.policySource,'native/build.json','native/global.json','scripts/build-native-engine.mjs',
      ...['N_m3u8DL-RE','N_m3u8DL-RE.Parser','N_m3u8DL-RE.Common'].map(name=>`native/locks/${name}/packages.lock.json`)])
      buildInputs[file]=hash(await fs.readFile(path.join(root,file)));
    const result={output,size:binary.length,sha256:hash(binary),sdk,runtime:recipe.runtimeVersion,buildInputs,
      sourceSha256:hash(archive),patchSha256:hash(await fs.readFile(path.join(root,recipe.patch))),
      policySha256:hash(await fs.readFile(path.join(root,recipe.policySource)))};
    await fs.writeFile(output+'.build.json',JSON.stringify(result,null,2)+'\n');
    console.log(`Native candidate built: ${result.sha256} (${result.size} bytes)`);
    return result;
  }finally{
    const relative=path.relative(runtime,buildRoot);
    if(!relative.startsWith('Nuvylen-engine-build-')||relative.includes(path.sep)||path.isAbsolute(relative))throw new Error('Unexpected native build directory.');
    await fs.rm(buildRoot,{recursive:true,force:true,maxRetries:5});
  }
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)
  await buildNativeEngine(process.argv[2]?path.resolve(process.argv[2]):undefined);
