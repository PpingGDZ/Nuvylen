import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=path.resolve(import.meta.dirname,'..');
const pkg=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'));
const catalog=JSON.parse(await fs.readFile(path.join(root,'electron/component-catalog.json'),'utf8'));
const source=path.join(root,'release/win-unpacked'),output=path.join(root,`release/Nuvylen-${pkg.version}`);
if(path.dirname(output)!==path.join(root,'release')||path.dirname(source)!==path.join(root,'release'))throw new Error('Package paths must stay inside the release directory.');
await fs.access(path.join(source,'Nuvylen.exe'));
// Replace a complete staged build instead of overlaying dist assets. Keep the
// previous checkout intact until local testing is complete.
try{
  await fs.access(output);
  const backup=path.join(root,'.runtime',`Nuvylen-package-before-${Date.now()}`);
  if(path.dirname(backup)!==path.join(root,'.runtime'))throw new Error('Backup path outside workspace runtime directory.');
  await fs.mkdir(path.dirname(backup),{recursive:true});
  await fs.rename(output,backup);
  console.log(`Previous local package preserved: ${backup}`);
}catch(error){if(error.code!=='ENOENT')throw error;}
await fs.rename(source,output);
const components=path.join(root,'.runtime/release-components');
const pack=path.join(root,`release/Nuvylen-components-${catalog.version.slice(0,12)}.zip`);
try{await fs.unlink(pack);}catch(error){if(error.code!=='ENOENT')throw error;}
const entries=catalog.files.map(item=>`Nuvylen-components-${catalog.version.slice(0,12)}-${item.name}.gz`);
const result=spawnSync('tar.exe',['-a','-cf',pack,'-C',components,...entries],{encoding:'utf8',windowsHide:true});
if(result.status!==0)throw new Error(result.stderr||result.stdout);
// Avoid accumulating obsolete component ZIPs during repeated local builds.
for(const name of await fs.readdir(path.join(root,'release'))){
  if(/^Nuvylen-components-[a-f0-9]{12}\.zip$/.test(name)&&name!==path.basename(pack))
    await fs.unlink(path.join(root,'release',name));
}
const sums=[];
for(const name of await fs.readdir(path.join(root,'release'))){
  if(/^Nuvylen-.*\.(zip|exe)$/.test(name)){
    const data=await fs.readFile(path.join(root,'release',name));
    sums.push(`${createHash('sha256').update(data).digest('hex')}  ${name}`);
  }
}
await fs.writeFile(path.join(root,'release/SHA256SUMS.txt'),sums.join('\r\n')+'\r\n');
await fs.writeFile(path.join(root,'release/本地测试说明.md'),`# Nuvylen 本地测试\n\n当前未发布到互联网，也没有配置公共组件下载地址。\n\n1. 免安装：打开 Nuvylen-${pkg.version} 中的 Nuvylen.exe，或解压 Nuvylen-${pkg.version}-win-x64.zip 后运行。\n2. 安装版：运行 Nuvylen-${pkg.version}-win-x64-setup.exe，可选择位置和快捷方式。卸载保留用户设置与下载记录。\n3. 首次启动先阅读并勾选声明；如提示组件缺失，请解压 ${path.basename(pack)}，点击“选择组件文件夹”选中解压后的文件夹。全部校验完成后自动进入主界面。\n4. 已安装完整组件的电脑无需重复安装。组件与记录保存在用户目录，不放在程序目录；覆盖升级应先正常退出软件。\n\n应用自有代码采用 MIT 许可证，署名 pingping；第三方组件保留各自许可证。\n\n当前选择未签名发行，无需购买证书。Windows 可能提示未知发布者或信誉不足，组织策略也可能限制运行；请核对来源和 SHA256SUMS.txt。\n\n这批文件用于本地验收；第三方对应源码审核、在线组件安装与干净 Windows 验收尚未完成，请勿对外发布。\n`);
console.log(`Local app: ${output}\nLocal component pack: ${pack}`);
