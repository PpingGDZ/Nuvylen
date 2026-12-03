const path=require('node:path');
module.exports=async context=>{
  if(context.electronPlatformName!=='win32')return;
  const {brandExecutable}=await import('./brand-executable.mjs');
  brandExecutable(path.join(context.appOutDir,'Nuvylen.exe'));
};
