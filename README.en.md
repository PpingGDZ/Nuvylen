<div align="center">
  <img src="electron/app-icon.png" width="64" height="64" alt="Nuvylen icon">
  <h1>Nuvylen · Video &amp; file downloader</h1>
  <p><strong>Paste a link. Download the file. Keep videos, music and installers in one place.</strong></p>
  <p>An open-source Windows download manager for M3U8 / HLS, DASH and HTTP / HTTPS files.</p>
  <p><a href="README.md">简体中文</a> · <strong>English</strong></p>
  <p>
    <a href="https://github.com/PpingGDZ/Nuvylen/releases"><img src="docs/assets/releases.en.svg" width="176" height="44" alt="Releases &amp; downloads: open GitHub Releases"></a>
    <a href="#get-started"><img src="docs/assets/guide.en.svg" width="176" height="44" alt="Quick start: read the guide"></a>
  </p>
  <p><a href="#downloads--versions">Choose an edition</a> · <a href="#supported-downloads">Features</a> · <a href="#choose-your-language">Languages</a> · <a href="#questions">Questions</a> · <a href="#contribute">Contribute</a></p>
</div>

**Nuvylen 0.1.2 is now available. Application source is MIT licensed.**
[Download installer EXE](https://github.com/PpingGDZ/Nuvylen/releases/download/v0.1.2/Nuvylen-0.1.2-win-x64-setup.exe)
· [Download portable ZIP](https://github.com/PpingGDZ/Nuvylen/releases/download/v0.1.2/Nuvylen-0.1.2-win-x64.zip)
· [Release notes &amp; SHA256](https://github.com/PpingGDZ/Nuvylen/releases/tag/v0.1.2).
Both editions include runtime components. Regular users do not need separate component packages or developer sources.

![Nuvylen video and file downloader: download workspace](docs/assets/downloads.en.png)

<p align="center"><sub>Actual app interface with sample tasks. This is not a speed benchmark.</sub></p>

## Downloads &amp; versions

**Choose the installer for everyday use, or the portable edition to run without installation.**
Open [GitHub Releases](https://github.com/PpingGDZ/Nuvylen/releases),
find the stable version marked **Latest**, and expand **Assets** to choose a file.

| Edition | Choose this file | How to use it |
| --- | --- | --- |
| **Installer** | [Download EXE](https://github.com/PpingGDZ/Nuvylen/releases/download/v0.1.2/Nuvylen-0.1.2-win-x64-setup.exe), about 198 MB | Choose a location, optionally create desktop and Start menu shortcuts, uninstall through Windows |
| **Portable** | [Download ZIP](https://github.com/PpingGDZ/Nuvylen/releases/download/v0.1.2/Nuvylen-0.1.2-win-x64.zip), about 243 MB | Extract to a writable folder and run `Nuvylen.exe` |
| **Source** | Repository code, or Source code in a release | For developers: follow the [development guide](CONTRIBUTING.md) to run or build |

**Platform: Windows x64.** Native macOS, Linux and Windows ARM packages are not provided.
`Source code` is not a runnable app. Regular users do not need the development cache.

The default installer and portable edition include the required runtime components.
The installer automatically extracts them into your chosen installation folder.
Read and accept the first-run declaration, then start using the app. No separate
component download, extraction or folder selection is needed. Integrity checks remain enabled.
Only optional lightweight builds or repair of damaged components may require network access.
Component archives are repair materials; regular users do not need to download them. Packages currently have no commercial
code signature; Windows may show an unknown-publisher warning. Compare files
with the release's SHA256 checksums.

**Future updates:** check **Settings → About**, or follow the update notice.
The app opens the matching GitHub release page for you to choose and download an update.
Exit normally before installing over the existing version or replacing portable app files.
Keep the app-data directory to retain settings and history. See [updating](#how-do-updates-preserve-my-history).

## Supported downloads

| Resource | Handling |
| --- | --- |
| **M3U8 / HLS video** | An M3U8 downloader that parses playlists, downloads segments and merges into MP4 or MKV according to settings |
| **DASH audio and video** | Download supported audio/video tracks and merge them |
| **Complete MP4, MP3 and other media files** | Save directly, without unnecessary segment merging |
| **ZIP, EXE, PDF, images and other regular files** | A file downloader for HTTP / HTTPS resources that retains the corresponding file type |

Common actions stay close to the task, from adding a link to finding the result:

- **Batch downloads and resume:** multiple links, pagination, search, multi-selection and up to 10 simultaneous tasks. Reuse compatible cache after validating resource identity.
- **Organize results:** automatic collision numbering, actual saved filenames and segment cleanup after success. Play media, open files or reveal their folders.
- **Handle different websites:** save and manage source-page rules; choose system, direct or proxy networking. Tasks currently start from pasted links; a browser sniffing extension is not included.
- **Work locally:** nine interface languages, system-aware light/dark appearance and close-to-tray behavior. Settings, tasks and history stay on your computer.

Transfer speed, range support, authorization, and resource stability depend on
the server. Nuvylen cannot guarantee access to every website, subscription
resource, or encrypted stream. It does not bypass DRM.

<details>
<summary><strong>See more: completed files and settings</strong></summary>

### Completed files

![Nuvylen completed files](docs/assets/completed.en.png)

### Settings

![Nuvylen general settings](docs/assets/settings.en.png)

</details>

## Get started

1. Read and accept the first-run declaration. The default complete edition opens the download workspace directly.
2. Choose **New download**, paste a complete HTTP / HTTPS resource link, and optionally enter a filename.
3. Start the download. Pause or resume from the task list; open the result from completed files.

If a server requires source information, enter the **website containing the video**
in advanced options. Entries such as `example.com` and `www.example.com` receive
a protocol automatically. A website homepage can be reused when the server
accepts it; servers requiring an exact playback page still need that page.
Keep the complete resource link, including any signature parameters.

## Choose your language

Nine interface languages are bundled for offline use. The default follows
supported system languages and falls back to English. Change it at any time in
**Settings → General → Language**.

| Chinese and English | Japanese and Korean | Other languages |
| --- | --- | --- |
| 简体中文<br>繁體中文<br>English | 日本語<br>한국어 | Español<br>Português (Brasil)<br>Français<br>Deutsch |

Switching preserves input, task state, and selection. Windows-owned file dialogs
use the Windows display language. Project documentation currently comes in
[Chinese](README.md) and [English](README.en.md).
Translation reviews are welcome; see [LOCALIZATION.md](LOCALIZATION.md).

## Questions

<details>
<summary><strong>Do the installer and portable editions share history?</strong></summary>

Yes. By default, both editions use the same app data for the same Windows user.
“Portable” means no installer is required; it does not mean an isolated profile.
Use a separate Windows user or a clean test environment to review first-run setup.

</details>

<details>
<summary><strong>Do I need to host a server?</strong></summary>

No. Settings, tasks, and history live on your computer. Files are downloaded
from their resource servers. Version checks and online component setup contact
GitHub. The current feedback feature prepares local feedback; it does not
automatically upload your records to the maintainer.

</details>

<details>
<summary><strong>Can direct mode still use my proxy allowance?</strong></summary>

Direct mode does not deliberately use an application-level proxy, but it cannot
bypass a system tunnel already handling Windows traffic. Routing and billing
depend on system settings, TUN, and your proxy rules. Check your proxy's connection
records when controlling metered traffic.

</details>

<details>
<summary><strong>Why does a link fail when the browser can play it?</strong></summary>

The server may check a source page, login authorization, signature validity, or
network exit address. A source page is not a login credential and cannot extend
a signature. Follow the task's error guidance; obtain a fresh link from the
original page if it has expired. Existing cache is reused only when resource
identity validation succeeds.

</details>

<details>
<summary id="how-do-updates-preserve-my-history"><strong>How do updates preserve my history?</strong></summary>

After you accept the terms and the app passes its integrity checks, Nuvylen checks for stable
app releases in the background at most once a day. Disable this in
**Settings → About → Check for updates automatically**, or check manually.
A dismissible notice offers release notes, a reminder in 24 hours, or skipping
that version. The download action opens that version’s GitHub Release page;
updates are never downloaded or installed automatically. Exit normally, then install the newer
installer over the old version or replace the portable app files. Keep the
existing app-data directory to retain settings and history. Back up important
data before upgrading.

</details>

<details>
<summary><strong>Why are development materials much larger than the app?</strong></summary>

Third-party source archives, build caches, and review evidence support development
and distribution compliance. They are separate from runtime components.
Regular users do not need the entire development cache.

</details>

## Contribute

```powershell
npm ci
npm run dev
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for build, engine, and test requirements.
Development currently targets Windows x64; desktop and native tests need
additional tools. The commands above do not constitute full release acceptance.

| Guide | Contents |
| --- | --- |
| [Development](CONTRIBUTING.md) | Environment, builds, tests, and change guidelines |
| [Localization](LOCALIZATION.md) | Catalogs, translations, and language-switch checks |
| [Security](SECURITY.md) | Requests, credentials, components, and reporting boundaries |
| [Publishing](docs/PUBLISHING.md) | Source preparation, release verification, and upgrades |
| [Third-party notices](THIRD_PARTY_NOTICES.md) | Dependencies, licenses, and corresponding-source materials |

Use [Issues for bug reports and suggestions](https://github.com/PpingGDZ/Nuvylen/issues).
Include the app version, Windows version, reproduction steps,
and sanitized errors. **Never post cookies, passwords, authorization headers,
signed resource URLs, or personal download databases.**

## License and acknowledgments

Nuvylen's own code is published by **pingping** under the [MIT License](LICENSE).
Use, modification, and redistribution, including closed-source derivatives, are
permitted subject to retaining the required copyright and license notices.
Project maintainer: [PpingGDZ](https://github.com/PpingGDZ).

Thanks to Electron, React, N_m3u8DL-RE, FFmpeg, and other open-source projects.
Third-party software retains its own names, copyrights, and license terms.
Nuvylen's MIT license does not replace them.
See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for distribution materials
and review status.

Only download content you are authorized to access and save, and follow
applicable laws and website terms.
