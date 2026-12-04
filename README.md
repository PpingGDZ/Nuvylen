<div align="center">
  <img src="electron/app-icon.png" width="64" height="64" alt="Nuvylen 图标">
  <h1>Nuvylen · 视频与文件下载器</h1>
  <p><strong>复制链接，下载文件。视频、音乐和安装包，都在一个窗口管理。</strong></p>
  <p>适用于 Windows 的开源桌面下载管理器，支持 M3U8 / HLS、DASH 和 HTTP / HTTPS 文件下载。</p>
  <p><strong>简体中文</strong> · <a href="README.en.md">English</a></p>
  <p>
    <a href="https://github.com/PpingGDZ/Nuvylen/releases"><img src="docs/assets/releases.zh-Hans.svg" width="176" height="44" alt="版本与下载：前往 GitHub Releases"></a>
    <a href="#开始使用"><img src="docs/assets/guide.zh-Hans.svg" width="176" height="44" alt="三步开始使用：查看使用指南"></a>
  </p>
  <p><a href="#下载与版本">选择版本</a> · <a href="#支持哪些下载">功能一览</a> · <a href="#选择熟悉的语言">界面语言</a> · <a href="#常见问题">常见问题</a> · <a href="#参与开发">参与开发</a></p>
</div>

**Nuvylen 0.1.2 已正式发布，源码采用 MIT 许可证。**
[下载安装版 EXE](https://github.com/PpingGDZ/Nuvylen/releases/download/v0.1.2/Nuvylen-0.1.2-win-x64-setup.exe)
· [下载免安装版 ZIP](https://github.com/PpingGDZ/Nuvylen/releases/download/v0.1.2/Nuvylen-0.1.2-win-x64.zip)
· [版本说明与 SHA256](https://github.com/PpingGDZ/Nuvylen/releases/tag/v0.1.2)。
两个版本均内置运行组件，普通用户无需另外下载组件包或开发源码。

![Nuvylen 视频下载器与文件下载器：下载工作区](docs/assets/downloads.zh-Hans.png)

<p align="center"><sub>实际软件界面，任务为演示数据，不代表下载测速结果。</sub></p>

## 下载与版本

**普通用户选择安装版；不想安装则选择免安装版。**
进入 [GitHub Releases](https://github.com/PpingGDZ/Nuvylen/releases)，
找到标记为 **Latest** 的正式版本，展开 **Assets** 下载对应文件。

| 你需要的版本 | 在发布页选择 | 如何使用 |
| --- | --- | --- |
| **安装版** | [下载 EXE](https://github.com/PpingGDZ/Nuvylen/releases/download/v0.1.2/Nuvylen-0.1.2-win-x64-setup.exe)，约 198 MB | 选择安装位置，可创建桌面和开始菜单快捷方式，通过 Windows 卸载 |
| **免安装版** | [下载 ZIP](https://github.com/PpingGDZ/Nuvylen/releases/download/v0.1.2/Nuvylen-0.1.2-win-x64.zip)，约 243 MB | 解压到可写文件夹，运行 `Nuvylen.exe` |
| **源码** | 仓库代码，或发布页的 Source code | 面向开发者，按[开发说明](CONTRIBUTING.md)运行或构建 |

**系统：Windows x64。** 暂无 macOS、Linux 或 Windows ARM 原生安装包。
`Source code` 不是可直接运行的软件；普通用户无需下载开发缓存。

默认安装版和免安装版已包含所需运行组件。安装 EXE 自动解压到所选安装目录；首次运行阅读并同意使用声明后即可使用，
不需要另下组件包、手动解压组件或选择组件目录。组件仍会进行完整性校验。
仅可选的轻量构建或组件损坏后的修复可能需要联网；组件包是备用修复材料，普通用户无需另外下载。
发行包暂未进行商业代码签名，Windows 可能显示未知发布者提示，请核对发布页提供的 SHA256。

**后续更新：** 在 **设置 → 关于** 检查新版本，或等待更新提示。
确认后打开对应的 GitHub 版本页，自行下载安装。正常退出后覆盖安装或替换程序文件，
保留应用数据目录即可保留设置和历史。详见[更新说明](#更新需要删除原来的软件吗)。

## 支持哪些下载

| 你想下载什么 | Nuvylen 如何处理 |
| --- | --- |
| **M3U8 / HLS 视频** | 作为 M3U8 下载器，解析清单、下载分片，按设置合并为 MP4 或 MKV |
| **DASH 音视频** | 下载支持的音视频轨道并合并 |
| **MP4、MP3 等完整媒体文件** | 直接保存，不进行不必要的分片合并 |
| **ZIP、EXE、PDF、图片等普通文件** | 作为文件下载器，通过 HTTP / HTTPS 下载并保留对应文件类型 |

从添加任务到找到成品，常用操作都在列表里完成：

- **批量下载与续传**：多链接添加、分页、搜索、多选，最多同时下载 10 个任务；资源身份校验通过后复用兼容缓存。
- **成品整理**：重名自动编号，显示实际保存名称，成功后清理分片；媒体可播放，普通文件可打开，也可定位文件夹。
- **适应不同网站**：保存和管理来源页规则，按需选择系统网络、直连或代理。当前通过复制链接添加任务，尚未提供浏览器嗅探插件。
- **本地使用习惯**：九种界面语言、跟随系统深浅主题、关闭到托盘；设置、任务和历史保存在本机。

不同服务器的速度、分段支持、授权方式和文件稳定性各不相同。Nuvylen 不能保证所有网站、
会员资源或加密流都可下载，也不提供 DRM 绕过。

<details>
<summary><strong>展开查看：已完成列表与设置</strong></summary>

### 已完成

![Nuvylen 已完成列表](docs/assets/completed.zh-Hans.png)

### 设置

![Nuvylen 常规设置](docs/assets/settings.zh-Hans.png)

</details>

## 开始使用

1. 首次运行时阅读并同意使用声明；默认完整版本会直接进入下载界面。
2. 点击 **新建下载**，粘贴完整 HTTP / HTTPS 下载链接；文件名可以留空。
3. 开始下载。在任务列表暂停、继续或查看失败原因，在已完成列表打开文件。

如果服务器要求来源信息，在高级选项中填写**视频所在网站**。
支持输入 `example.com` 或 `www.example.com`，程序会补全协议。
允许首页作为来源的网站可复用首页；要求具体播放页的网站仍需填写该播放页。
资源下载链接应保留完整内容，尤其不要删去签名参数。

## 选择熟悉的语言

软件内置九种界面语言，无需在线翻译。首次运行跟随系统语言，不匹配时使用英语；
可在 **设置 → 常规 → 语言** 中随时切换。

| 中文与英语 | 日语与韩语 | 其他语言 |
| --- | --- | --- |
| 简体中文<br>繁體中文<br>English | 日本語<br>한국어 | Español<br>Português (Brasil)<br>Français<br>Deutsch |

切换语言保留正在输入的内容、任务与选择状态。Windows 自带的文件选择窗口使用系统语言。
项目说明目前提供[中文](README.md)和[英文](README.en.md)；欢迎按[翻译指南](LOCALIZATION.md)协助校对。

## 常见问题

<details>
<summary><strong>免安装版会和安装版共享记录吗？</strong></summary>

会。同一个 Windows 用户下，两种版本默认使用同一份应用数据。“免安装”指无需安装程序，
不代表隔离的用户配置。首次体验流程请使用独立的 Windows 用户或干净测试环境验证。

</details>

<details>
<summary><strong>软件是否需要我自己部署服务器？</strong></summary>

不需要。任务、设置和下载记录保存在本机，资源从对应服务器下载。
检查版本和在线准备组件会访问 GitHub。当前问题反馈功能生成本地反馈内容，不会自动把记录上传给维护者。

</details>

<details>
<summary><strong>直连会不会消耗代理流量？</strong></summary>

应用内“直连”不主动使用应用层代理，但无法绕过 Windows 已启用的系统隧道。
实际出口与计费取决于系统代理、TUN 和代理软件规则。需要控制流量时，请同时检查代理软件的连接记录。

</details>

<details>
<summary><strong>为什么网页能播放，复制链接却下载失败？</strong></summary>

服务器可能校验来源页、登录授权、签名有效期或请求出口。来源页不是登录凭据，
也不能延长签名有效期。按任务里的原因指引补充信息；链接过期时，需要回原网页取得有效链接。
只有资源身份校验通过时，替换链接才能继续使用原缓存。

</details>

<details>
<summary id="更新需要删除原来的软件吗"><strong>更新需要删除原来的软件吗？</strong></summary>

首次同意使用声明且程序完整后，默认每天最多在后台检查一次正式版本；
可在 **设置 → 关于 → 自动检查更新** 关闭，也可随时手动检查。
发现更新后显示可关闭的提示，支持查看更新内容、稍后提醒和忽略该版本。
“前往下载”打开对应版本的 GitHub 发布页，由你选择下载；不会自动下载安装。
正常退出后，安装版运行新版安装器覆盖安装，免安装版用新版程序文件替换。
保留原有用户数据目录，设置和记录即可保留；更新前建议备份重要数据。

</details>

<details>
<summary><strong>开发材料为什么比安装包大很多？</strong></summary>

第三方源码、构建缓存和审查材料服务于开发与分发合规，不是普通用户的运行组件。
使用软件无需下载整套开发缓存。具体运行文件以正式发布的组件清单为准。

</details>

## 参与开发

```powershell
npm ci
npm run dev
```

构建、引擎准备和测试要求见 [CONTRIBUTING.md](CONTRIBUTING.md)。当前开发环境为 Windows x64，
部分桌面及原生组件测试需要额外工具，不是仅执行上述命令就完成发行验收。

| 文档 | 内容 |
| --- | --- |
| [开发与验证](CONTRIBUTING.md) | 环境、构建、测试与修改原则 |
| [翻译维护](LOCALIZATION.md) | 语言目录、词条与切换验证 |
| [安全说明](SECURITY.md) | 请求、凭据、组件及反馈边界 |
| [发布流程](docs/PUBLISHING.md) | 源码整理、发行校验与升级验证 |
| [第三方声明](THIRD_PARTY_NOTICES.md) | 依赖、许可和对应源码材料 |

通过 [Issues 报告问题或提出建议](https://github.com/PpingGDZ/Nuvylen/issues)。
请提供软件版本、系统版本、操作步骤与脱敏后的错误。
**不要公开 Cookie、密码、授权头、带签名的完整下载地址或个人下载数据库。**

## 许可与致谢

Nuvylen 自有代码由 **pingping** 以 [MIT License](LICENSE) 发布，允许使用、修改和再分发，
包括闭源二次开发；请保留许可证要求的版权与许可声明。
项目维护账号：[PpingGDZ](https://github.com/PpingGDZ)。

感谢 Electron、React、N_m3u8DL-RE、FFmpeg 和其他开源项目。
第三方软件保留各自名称、版权与许可证，不因本项目采用 MIT 而改变。
具体分发材料和审查状态见[第三方声明](THIRD_PARTY_NOTICES.md)。

请仅下载你有权访问和保存的内容，并遵守适用法律及网站条款。
