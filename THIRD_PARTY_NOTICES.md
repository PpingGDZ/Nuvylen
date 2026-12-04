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

Moving media binaries to first-run component downloads does not remove
redistribution duties. The local delivery includes 84 selected prepared source
archives, 275 original rav1e registry archives, fixed FFmpeg/recipe/supporting
sources and matching Rust standard-library source. The selected 89 build stages
and 658 Rust package license choices are recorded in
`distribution/ffmpeg/LICENSE_REVIEW.json`. Full binary notices and source-access
instructions are in `licenses/ffmpeg-dependencies`.

The separate source assets, manifest and checksums must accompany the matching
component release; see `distribution/ffmpeg/SOURCE_ACCESS.md` and `REBUILD.md`.
Ordinary users do not need these source assets to run Nuvylen. Original per-file
grants and simultaneous license obligations remain applicable; the application's
MIT license does not replace them.

Local preparation is not public availability or overall release approval.
Original final rav1e lockfile recovery and a bit-identical FFmpeg rebuild are
not claimed. The recovered registry source superset, original recipe,
prepared-source changes, selected license choices and full notices are retained.
See `licenses/SOURCE_REQUIREMENTS.md` for publication and final-package conditions.

No MediaGo, HeiSir2014 or Momo project code or assets have been copied into this application.

The local source preview includes `distribution/ffmpeg` for source evidence,
recipes, patches and review scope. Large source archives stay in separate
release attachments; only the compact notices and source-access instructions
are added to binary distributions. Source delivery retains optional, test and
other-target packages conservatively, without asserting that all are linked.
