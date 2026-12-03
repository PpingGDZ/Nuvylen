# Third-party components

Nuvylen's own application code is Copyright (c) 2026 pingping and is licensed under the MIT License in `LICENSE`. Nuvylen uses the following components, which retain their own licenses. Do not remove their copyright or license notices when redistributing. Renaming Nuvylen does not change third-party authorship.

| Component | License / source |
|---|---|
| React / React DOM | MIT, https://github.com/facebook/react |
| React Scheduler | MIT, https://github.com/facebook/react/tree/main/packages/scheduler |
| Undici | MIT, https://github.com/nodejs/undici |
| Lucide icons | ISC, https://github.com/lucide-icons/lucide |
| Electron | MIT and bundled third-party notices, https://github.com/electron/electron |
| N_m3u8DL-RE v0.6.0-beta with Nuvylen changes | MIT, https://github.com/nilaoda/N_m3u8DL-RE/tree/v0.6.0-beta. Combined patch in `patches/re-nuvylen.patch`; added source in `native/NuvylenNetworkPolicy.cs`. |
| .NET 10.0.12 runtime bundled with N_m3u8DL-RE | MIT and third-party notices in `licenses/dotnet-runtime`, copied from the matching runtime package; https://github.com/dotnet/runtime |
| System.CommandLine 2.0.0-rc.2.25502.107 | MIT; license and source provenance in `licenses/native-dependencies`. |
| Spectre.Console / Spectre.Console.Ansi 0.57.1 | MIT; license and source provenance in `licenses/native-dependencies`. |
| FFmpeg n9.0.2-61-gd59078794d-20261121, LGPL v3-or-later shared build | See `licenses/ffmpeg-distribution`, https://github.com/BtbN/FFmpeg-Builds and https://ffmpeg.org/legal.html |

Runtime download provenance and SHA-256 values are recorded in `resources/engines/manifest.json` and `electron/component-catalog.json`. The November 21 immutable FFmpeg release was downloaded and its nine shipped media files were confirmed byte-identical to the previous moving “latest” archive. FFmpeg runs as a separate process alongside its shared libraries.

Full npm runtime notices are in `licenses/npm`; Electron's MIT notice is in `licenses/electron`. Electron's Chromium and other embedded dependency notices ship as `LICENSES.chromium.html` beside Nuvylen.exe. They are deliberately kept in the installer and ZIP.

The reviewed native build uses the SDK in `native/global.json`, runtime and recipe in `native/build.json`, and three NuGet lockfiles in `native/locks`. Its source archive, patch, added policy source and build inputs are pinned in the engine manifest. `scripts/build-native-engine.mjs` builds a candidate without automatically trusting a new hash.

Moving the media binaries to a first-run component download does not remove redistribution duties. The exact FFmpeg core source has been collected and hashed. The recipe commit has been matched to the upstream release tag and successful scheduled build, and the release asset digest matches the pinned archive. The associated 2,257,452,332-byte source-cache artifact has now been collected and its upstream SHA256 verified; 129 regular source archives and 129 aliases were inventoried without executing upstream code. Complete transitive license clearance, source-tree revision correspondence and build-image/toolchain provenance remain unverified. `licenses/source-manifest.json` deliberately records this as incomplete. `licenses/SOURCE_REQUIREMENTS.md` tracks the remaining work. This local test build is not a declaration that this review is complete. The application's MIT license does not replace the licenses of these components.

No MediaGo, HeiSir2014 or Momo project code or assets have been copied into this application.

The local source preview separately includes `distribution/ffmpeg` with
upstream notice candidates, fixed build recipes and source-correspondence
evidence. These materials do not constitute a complete corresponding-source
distribution or a cleared linked dependency inventory. They are excluded from
the application package. Final selected dependencies, generated/prepared
sources, rav1e's post-update build lock state and original build provenance
remain under review.
