# Public distribution requirements — not yet complete

Update 2026-12-02: the selected upstream dependency Docker build record
was collected and its pinned hash, six OCI blobs, generated Dockerfile,
89 stage declarations and 84 source-archive mounts were verified.
Selected script inputs and four AOM/aribb24 patches are now retained in
the review directory. This narrows the cache scope and identifies the
base/result image digests; it does not provide rav1e's post-update lockfile,
the complete image or a final linked-dependency/license inventory.
See `distribution/ffmpeg/BUILD_STATE.md`. The source status remains incomplete.

The exact image config and two selected original image/cache layers have
since been recovered and hashed. They supply 275 rav1e registry archives,
16,156 matching unpacked source files, 499 notice candidates, 134 installed
pkg-config files, 141 library hashes and 16 installed notice candidates.
The three registry archives added relative to the old lock also match
independent registry downloads. The final root lockfile and final link/feature
scope are still absent. The nine registry packages lacking standalone notices
have since been supplemented by 16 complete upstream notices, with 2,894
published files matched to fixed commits. See
`distribution/ffmpeg/RUST_NOTICE_BINDINGS.md` for the exact scope and exclusions.
See `distribution/ffmpeg/BUILD_CACHE.md`. Raw layers stay outside all previews
and user packages; a notice inventory does not replace corresponding source.

This file records release blockers. It is not a legal clearance or a substitute for the third-party licenses.

- **Application license — completed:** the owner selected MIT, with Copyright (c) 2026 pingping. Preserve the root LICENSE in source and binary distributions. `private: true` remains an npm publication safeguard; it does not cancel the MIT license.
- **FFmpeg:** existing binaries are the LGPL v3-or-later shared build n9.0.2-61-gd59078794d-20261121. The immutable archive and its SHA256 are pinned in `resources/engines/manifest.json`; shipped file hashes are in `electron/component-catalog.json`. The exact core source commit d59078794d80f5256d5def27e10bb5400a13195c is collected. Recipe commit 7f2a6b1050d302144de8366afa37a75e46f326aa is matched to the upstream release tag, successful scheduled workflow run and win64/lgpl-shared/9.0 build job, and the release asset digest matches the pinned archive. Run `npm run sources:verify` to repeat these read-only checks and inventory the dependency recipes. The same run's 2,257,452,332-byte download-cache artifact has now been collected and matches the SHA256 in `source-manifest.json`. Its 129 regular source archives and 129 aliases were inventoried; upstream symlinks were recorded rather than created. `scripts/inspect-source-cache.py` repeats the integrity check, and `scripts/review-ffmpeg-sources.py` gathers source-license evidence without running upstream scripts. Complete transitive license clearance, cached-tree revision correspondence, and build-image/toolchain provenance remain incomplete; `source-manifest.json` must not be changed to complete without evidence. Possession of the cache and candidate license texts alone is insufficient.
- **FFmpeg source evidence:** `distribution/ffmpeg` in the source preview contains 1084 cache notice candidates, two separately collected notices, pinned recipes and supplemental correspondence reports. It is deliberately excluded from the installed app. Tracked files in 138 Git roots match exactly or by newline conversion; another 39 nested module trees match all 42,475 tracked blobs. Both different parent gitlinks have pinned recipe replacement declarations. `MODULE_SCOPE.md` accounts for all 28 uninitialized gitlinks using the selected recipe, with limitations and remaining uncertainty recorded. The fixed dlg and greatest sources needed by parent build preparation were collected separately; their notices are validated against the hashed archives. libiconv, gnulib and AMF's special source preparations now match the declared recipe. The 352 librsvg registry crates match their recorded checksums. SVN locations/revisions match, with Xvid keyword expansion verified and 22 generated LAME files still differing. The actual linked graph remains open. rav1e's build runs `cargo update cc`; its separately recovered original registry layer closes the missing source-cache inventory gap but does not reconstruct the final root lockfile or enabled feature/link graph. Do not assume all optional/dev/other-target packages are linked. Developer release checks continue to block publication.
- **N_m3u8DL-RE:** MIT license is present. Preserve `patches/re-nuvylen.patch`, `native/NuvylenNetworkPolicy.cs`, the build recipe, SDK pin, dependency locks and builder in source releases. The reviewed native engine passed media/security regression and matching clean rebuilds. A new build still produces a candidate and cannot silently update trusted hashes.
- **.NET and native dependencies:** the final reviewed engine pins .NET 10.0.12 and SDK 10.0.401. Matching runtime license and third-party notices are in `licenses/dotnet-runtime`; System.CommandLine and Spectre licenses/provenance are in `licenses/native-dependencies`. Any future SDK/runtime/dependency change requires renewed checks.
- **Electron:** retain `LICENSES.chromium.html` beside the executable, as well as the MIT license. The packaging allowlist must not remove it.
- **npm runtime dependencies:** full notices for React, React DOM, Scheduler, Lucide and Undici are copied under `licenses/npm`.
- **Name and assets:** app-owned assets are local vector/code-generated N artwork. Repository and trademark/name availability still need review; consistency of naming is not trademark clearance.
- **Declaration:** the app requires an explicit versioned acknowledgement and describes rights, privacy and proxy traffic. An acknowledgement does not itself eliminate developer liability or confer permission to download a third party's content.
- **Code signing — optional:** the owner chose unsigned Windows distribution. Purchasing a certificate is not a release blocker. Release notes must honestly describe possible Windows publisher/reputation prompts; do not claim the binaries are signed.

Both the installed app and optional downloaded components need to be covered by the final distribution review. Do not publish this directory or the local test artifacts as an approved release until the checklist has been completed.
