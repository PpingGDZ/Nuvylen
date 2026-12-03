import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {safeName} from './core.mjs';

const normalized=file=>process.platform==='win32'?path.resolve(file).toLowerCase():path.resolve(file);

export function reserveOutput(task,tasks,policy='rename'){
  const extension=String(task.output||'mp4').replace(/^\./,'').toLowerCase();
  let title=String(task.title||'');
  if(['hls','dash','mss'].includes(task.kind))title=title.replace(/\.(?:m3u8|mpd|ism|isml|ismc)(?=\.|$)/ig,'');
  if(extension&&title.toLowerCase().endsWith(`.${extension}`))title=title.slice(0,-extension.length-1);
  const base=path.join(task.saveDir,safeName(title));
  const reserved=new Set(tasks.filter(other=>other!==task&&other.outputPath).map(other=>normalized(other.outputPath)));
  const occupied=file=>fs.existsSync(file)||reserved.has(normalized(file));
  const existing=String(task.outputPath||'');
  let target=existing&&path.extname(existing).slice(1).toLowerCase()===extension?existing:base+'.'+extension;
  if(!occupied(target))return target;
  if(policy==='error')throw new Error('保存位置已有同名文件。请修改文件名，或在设置中启用自动改名。');
  let index=1;
  do{
    target=base+' ('+index+').'+extension;
    index++;
  }while(occupied(target));
  return target;
}

export async function publishOutput(staged,task,tasks,policy='rename'){
  // Publish with exclusive creation so another writer can never be overwritten.
  for(let attempts=0;attempts<1000;attempts++){
    task.outputPath=reserveOutput(task,tasks,policy);
    try{
      try{await fsp.link(staged,task.outputPath);}
      catch(error){
        if(!['EXDEV','EPERM','ENOTSUP','EOPNOTSUPP','ENOSYS'].includes(error.code))throw error;
        await fsp.copyFile(staged,task.outputPath,fs.constants.COPYFILE_EXCL);
      }
    }catch(error){
      if(error.code==='EEXIST'&&policy==='rename')continue;
      if(error.code==='EEXIST')throw new Error('保存位置已有同名文件。请修改文件名，或在设置中启用自动改名。');
      throw error;
    }
    await fsp.unlink(staged).catch(()=>{});
    return;
  }
  throw new Error('同名文件过多，请修改文件名。');
}
