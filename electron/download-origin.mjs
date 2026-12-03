import fs from 'node:fs/promises';
import path from 'node:path';

// Preserve Windows' Internet-file handling for files opened from our history.
// Never put signed URL paths, query parameters or request credentials in ADS.
export async function markInternetDownload(file,source,{platform=process.platform,writeFile=fs.writeFile}={}){
  if(platform!=='win32')return;
  if(!path.isAbsolute(file))throw new Error('成品路径无效');
  const url=new URL(source);
  if(!['https:','http:'].includes(url.protocol))throw new Error('下载来源无效');
  await writeFile(`${file}:Zone.Identifier`,`[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=${url.origin}/\r\n`,{encoding:'utf8'});
}
