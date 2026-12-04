# Source and notice delivery requirements

Local preparation reviewed on 2026-12-03. This records the distribution
arrangement and remaining publication conditions; it is not a guarantee of
legal clearance for every use, patent or jurisdiction.

## Prepared locally

- **Application:** MIT, Copyright (c) 2026 pingping. Preserve `LICENSE`;
  third-party licenses remain independent.
- **FFmpeg:** LGPL v3 or later, shared build
  n9.0.2-61-gd59078794d-20261121, core
  `d59078794d80f5256d5def27e10bb5400a13195c`, recipe
  `7f2a6b1050d302144de8366afa37a75e46f326aa`.
  The selected 89 stages use 84 prepared source archives. Supply these as a
  conservative source superset together with the core, recipes, modifications,
  supporting modules and Rust sources. An exact retained linker-member map
  is not claimed or substituted by the stage list.
- **Rust:** 275 original rav1e registry archives, 352 vendored librsvg packages
  and matching Rust standard-library source with 31 vendored packages.
  `distribution/ffmpeg/LICENSE_REVIEW.json` records 658 package license
  selections. Supplemented notice bindings retain exact source comparisons.
- **Notices:** `licenses/ffmpeg-dependencies` contains full deduplicated texts,
  an index, license selections and source-access instructions for binary
  distributions. Original per-file texts remain in source evidence.
  Standard templates accompanying old author/license declarations are labeled
  as templates; no upstream copyright notice or date is invented.
- **Source delivery:** `distribution/ffmpeg/SOURCE_ACCESS.md` and `REBUILD.md`
  describe the separate source assets, verification, source layout,
  modification and relinking. The application does not fetch these source
  archives during first-run setup.
- **N_m3u8DL-RE:** MIT. Keep the original license, combined patch, added policy
  source, fixed build recipe, SDK pin and dependency locks. Existing native
  engine rebuild, media and security reports remain separate from FFmpeg.
- **.NET/native dependencies:** matching runtime notices are under
  `licenses/dotnet-runtime`; System.CommandLine and Spectre notices are under
  `licenses/native-dependencies`.
- **Electron/npm:** keep Electron's MIT license and `LICENSES.chromium.html`
  beside the executable; full React, Scheduler, Lucide and Undici notices
  remain in `licenses/npm`.

## Evidence and limits

The source set retains prepared inputs rather than treating generated files
as missing source. LAME's exact preparation delta is included; its original
SVN comparison remains a historical failed comparison. The libjxl optional
libjpeg-turbo module is not an input to the selected CMake build; the supporting
script inspection is retained in `SUPPLEMENTAL_NOTICES.json`.

The original final rav1e root Cargo.lock was not retained upstream. All
275 recovered registry source archives and the original update recipe are
supplied instead; a newly generated lockfile must not be called original.
No bit-identical FFmpeg rebuild or complete original toolchain image is
claimed. GCC runtime Target Code is addressed under the applicable GCC Runtime
Library Exception and retained recipe/compiler evidence, not by declaring
arbitrary GPL code exempt. See the exact scope in `LICENSE_REVIEW.json`.

## Conditions before public binary distribution

1. Generate source assets and read back every member using
   `scripts/prepare-ffmpeg-delivery.py` and `verify-ffmpeg-delivery.py`.
   `licenses/source-manifest.json` records local preparation only. The release
   checker verifies the actual assets and current input hashes.
2. Upload every source part, metadata ZIP, manifest and checksums beside the
   matching component release. Verify access without authentication and put
   an explicit source link beside downloads. An expiring Actions URL alone
   is not the delivery arrangement.
3. Rebuild final installer/portable packages with refreshed notices and source
   instructions. Component recovery ZIPs and standalone component notices must
   also retain them. Reverify the actual delivered files.
4. Complete independent online installation/update and clean-Windows
   acceptance. Local source preparation does not complete these steps.

Keep LGPL modification/relinking rights and MPL-covered source available under
their respective terms. Nuvylen's own code stays MIT. Copyright permissions
do not provide every possible codec patent right, name/trademark clearance,
or permission to download a third party's content. A user acknowledgement
does not eliminate developer liability.

The owner selected unsigned Windows distribution; purchasing a certificate
is not required by this checklist. Describe possible Windows publisher or
reputation prompts accurately.
