import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
export function saveFeedback(dir,input,environment){
  const categories=['下载问题','界面与操作','功能建议','其他'];
  if(!input||!categories.includes(input.category)||typeof input.description!=='string'||input.description.trim().length<10||input.description.length>8000||typeof input.contact!=='string'||input.contact.length>200||typeof input.includeEnvironment!=='boolean')throw new Error('请填写 10–8000 字的问题描述，联系方式不超过 200 字');
  const folder=path.join(dir,'feedback');fs.mkdirSync(folder,{recursive:true});
  if(fs.readdirSync(folder).filter(name=>name.endsWith('.json')).length>=200)throw new Error('本地反馈单已达 200 份，请先整理反馈文件夹');
  const id=randomUUID(),report={id,createdAt:new Date().toISOString(),status:'local-only',category:input.category,description:input.description.trim(),contact:input.contact.trim()};
  if(input.includeEnvironment)report.environment={version:environment.version,platform:environment.platform,arch:environment.arch,networkMode:environment.networkMode};
  const file=path.join(folder,`${new Date().toISOString().slice(0,10)}-${id}.json`);
  fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n',{encoding:'utf8',flag:'wx',mode:0o600});return {id,file};
}
