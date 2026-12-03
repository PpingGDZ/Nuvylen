import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {markInternetDownload} from '../electron/download-origin.mjs';
test('Windows downloads retain Internet provenance without leaking signed URLs',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nuvylen-origin-'));
 try{
  const file=path.join(root,'setup.exe');await fs.writeFile(file,'downloaded bytes');
  const records=[];
  await markInternetDownload(file,'https://example.test/private/signed-path?token=secret',{platform:'win32',writeFile:async(...args)=>records.push(args)});
  assert.equal(records[0][0],file+':Zone.Identifier');
  assert.equal(records[0][1],'[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=https://example.test/\r\n');
  assert.equal(records[0][1].includes('secret'),false);
  await markInternetDownload(file,'https://example.test/x',{platform:'linux',writeFile:()=>assert.fail('non-Windows should not write ADS')});
  if(process.platform==='win32'){
    await markInternetDownload(file,'https://example.test/x');
    assert.match(await fs.readFile(file+':Zone.Identifier','utf8'),/ZoneId=3/);
  }
  assert.equal(await fs.readFile(file,'utf8'),'downloaded bytes');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
