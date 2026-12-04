const path=require('node:path');
module.exports=async context=>{
  if(context.electronPlatformName!=='win32')return;
  const fs=require('node:fs/promises'),{createHash}=require('node:crypto');
  const catalog=JSON.parse(await fs.readFile(path.join(context.packager.projectDir,'electron/component-catalog.json'),'utf8'));
  const bundled=context.packager.config.extraResources?.some(entry=>typeof entry==='object'&&entry.to==='engines');
  if(bundled){
    const directory=path.join(context.appOutDir,'resources/engines');
    const actual=(await fs.readdir(directory)).sort(),expected=catalog.files.map(file=>file.name).sort();
    if(JSON.stringify(actual)!==JSON.stringify(expected))throw new Error('Bundled component inventory differs from the reviewed catalog.');
    for(const item of catalog.files){
      const file=path.join(directory,item.name),stat=await fs.lstat(file),bytes=await fs.readFile(file);
      if(!stat.isFile()||stat.isSymbolicLink()||bytes.length!==item.size||createHash('sha256').update(bytes).digest('hex')!==item.sha256)
        throw new Error(`Bundled component validation failed: ${item.name}`);
    }
  }
  const {brandExecutable}=await import('./brand-executable.mjs');
  brandExecutable(path.join(context.appOutDir,'Nuvylen.exe'));
};
