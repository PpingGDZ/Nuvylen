import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {NtExecutable,NtExecutableResource,Data,Resource} from 'resedit';
export function brandExecutable(file){
 const root=path.resolve(import.meta.dirname,'..');
 const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
 const exe=NtExecutable.from(fs.readFileSync(file),{ignoreCert:true});
 const res=NtExecutableResource.from(exe);
 const icons=Data.IconFile.from(fs.readFileSync(path.join(root,'electron/app-icon.ico')));
 const groups=Resource.IconGroupEntry.fromEntries(res.entries);
 for(const group of groups)Resource.IconGroupEntry.replaceIconsForResource(res.entries,group.id,group.lang,icons.icons.map(i=>i.data));
 if(!groups.length)Resource.IconGroupEntry.replaceIconsForResource(res.entries,1,1033,icons.icons.map(i=>i.data));
 for(const version of Resource.VersionInfo.fromEntries(res.entries)){
  version.setFileVersion(pkg.version);version.setProductVersion(pkg.version);
  for(const language of version.getAllLanguagesForStringValues())version.setStringValues(language,{ProductName:'Nuvylen',FileDescription:'Nuvylen',InternalName:'Nuvylen',OriginalFilename:'Nuvylen.exe',CompanyName:pkg.author,LegalCopyright:'Copyright (c) 2026 '+pkg.author});
  version.outputToResourceEntries(res.entries);
 }
 res.outputResource(exe);fs.writeFileSync(file,Buffer.from(exe.generate()));
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url&&process.argv[2]){brandExecutable(path.resolve(process.argv[2]));console.log('Updated executable icon and product identity.');}
