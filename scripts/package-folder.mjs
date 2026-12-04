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
if(process.argv.includes('--keep-component-pack')){
  // App-only repairs must not change an already published immutable archive.
  // verify-local-package checks every component and notice before delivery.
  await fs.access(pack);
}else{
  try{await fs.unlink(pack);}catch(error){if(error.code!=='ENOENT')throw error;}
  const entries=catalog.files.map(item=>`Nuvylen-components-${catalog.version.slice(0,12)}-${item.name}.gz`);
  const exclusions=['include','lib','presets'].map(name=>`--exclude=licenses/ffmpeg-distribution/${name}`);
  const result=spawnSync('tar.exe',['-a','-cf',pack,...exclusions,'-C',components,...entries,
    '-C',root,'LICENSE','THIRD_PARTY_NOTICES.md','licenses'],{encoding:'utf8',windowsHide:true});
  if(result.status!==0)throw new Error(result.stderr||result.stdout);
}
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
await fs.writeFile(path.join(root,'release/本地测试说明.md'),`# Nuvylen 本地测试\n\n版本 ${pkg.version}。主程序仓库 PpingGDZ/Nuvylen 保持私有；运行组件使用独立的 PpingGDZ/Nuvylen-components 测试发布源。这批文件用于正式发布前验收。\n\n1. 免安装：打开 Nuvylen-${pkg.version} 中的 Nuvylen.exe，或解压 Nuvylen-${pkg.version}-win-x64.zip 后运行；请保持整个文件夹完整。\n2. 安装版：运行 Nuvylen-${pkg.version}-win-x64-setup.exe，可选择位置和快捷方式。卸载保留用户设置与下载记录。\n3. 默认安装版和免安装版已包含全部必要运行组件。安装 EXE 会自动将主程序和组件解压到所选安装目录；首次启动阅读并同意声明后直接使用，无需另外下载组件、选择组件文件夹或联网激活。组件损坏时才使用设置中的修复功能。\n4. 同一 Windows 用户下，安装版与免安装版共用设置和记录；覆盖升级应先正常退出软件。随包组件在程序目录中，运行缓存写入用户数据目录，不向只读安装目录写临时文件。\n5. 完整首次使用、安装和覆盖升级流程请在没有安装过本程序、没有开发环境的 Windows x64 电脑上，按源码中的“本地发布验收.md”测试；不要删除本机真实记录来模拟新电脑。\n\n应用自有代码采用 MIT 许可证，署名 pingping；第三方组件保留各自许可证。组件恢复包随附许可证及源码获取说明。FFmpeg 对应源码和构建材料位于组件测试发布源及本地 ffmpeg-source-44902425207；公开状态以匿名下载验证为准。这些开发材料不进入安装包，普通用户无需下载。\n\n当前为未签名构建。请从可信来源获取，并核对 SHA256SUMS.txt。\n\n公开发布前仍需完成干净 Windows 的离线首次使用、真实安装与卸载、应用更新发布源及实际附件下载验收；组件在线下载只属于可选轻量构建和损坏修复路径。本地打包成功不等于这些检查通过。\n`);
console.log(`Local app: ${output}\nLocal component pack: ${pack}`);
