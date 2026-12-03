# 开发与验证

维护者为 pingping，应用自有代码使用根目录的 MIT 许可证。第三方组件保留各自许可。
当前仓库仍在准备中，本地源码预览包尚未完成正式发行验收。

## 环境

- Windows x64，Node.js 24 或更高版本，npm。
- 修改/重建媒体引擎需要 `native/global.json` 指定的 .NET SDK。
- 媒体引擎使用固定上游归档、Nuvylen 补丁、依赖锁和运行时版本。
  不应因为本机生成了不同文件就直接更新受信任哈希。

```powershell
npm ci
npm run build
npm test
node scripts/build-native-engine.mjs
```

候选引擎默认写入 `.runtime/Nuvylen-engine-from-source.exe`，不会自动覆盖在用组件。
可设置 `NUVYLEN_TEST_ENGINE` 后运行 `node tests/media.integration.mjs` 验证候选。
完整组件准备使用 `npm run engines:setup`。

## 修改原则

- 使用合成的本地媒体和隔离的数据目录测试，不连接个人浏览器配置。
- 修复下载逻辑时验证文件身份、续传、暂停、跳转、长度与输出校验。
- 界面修改保持现有设计，并验证浅色、深色、键盘操作和最小窗口。
- 下载进度不等同于任务生命周期结束；清理验证等待后台任务完成。
- 不提交 `.runtime`、下载文件、组件二进制、签名 URL、数据库或个人路径。
- 安装器测试会结束测试程序；不要与其他桌面测试并行。

## 本地发行

`npm run dist` 只构建本地文件，不上传。`node scripts/prepare-source.mjs --preview`
生成白名单源码预览包；`node scripts/check-release.mjs` 列出公共发布阻塞项。
完成用户验收及发布审查后，才准备 GitHub Release。

打包后运行 `npm run release:verify`，核对成品中的前端、主进程、配置、
组件包及 SHA256SUMS。首次使用测试与桌面偏好测试按顺序运行：

```powershell
node scripts/test-component-setup.mjs
node scripts/test-desktop-preferences.mjs --packaged
```

这些测试使用隔离的空白数据目录，仍运行于本机 Windows，不能替代干净虚拟机。
在线与干净机器验收记录必须匹配当前仓库、组件清单与程序哈希；
同为 0.1.2 版本的旧测试记录不能替代新成品的验收。
