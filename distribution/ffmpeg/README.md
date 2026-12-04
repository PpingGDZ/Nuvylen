# FFmpeg source delivery and review evidence

This directory records the locally prepared source-delivery review. The actual
source archives are separate Release attachments, not files inserted into
the application. Public upload, final binary packaging and Windows/online
acceptance are separate conditions; `releaseCleared: false` is intentional.

## Delivery

`SOURCE_ACCESS.md` explains the planned download location and full asset set.
`REBUILD.md` describes retained configuration, source layout and modification.
The generated `SOURCE_DELIVERY.json` inventories independent ZIPs containing:

- 84 prepared source archives selected by 89 build stages;
- 275 original rav1e registry archives;
- fixed FFmpeg, recipe and supporting sources and matching Rust library source;
- source correspondence evidence, patches, full notices and verification tools.

The conservative source superset retains optional/test/other-target inputs.
It does not claim every supplied package is linked. The original 129-archive
cache also contains disabled and GPL/nonfree variants; the selected delivery
uses the narrower selected Windows scope.

`LICENSE_REVIEW.json` records stage license choices and 658 Rust package
reviews. `SUPPLEMENTAL_NOTICES.json` binds missing notices to fixed sources
and resolves the selected libjxl submodule scope. Full binary notices are in
`licenses/ffmpeg-dependencies`; they accompany both application and component
downloads, while these larger audit materials stay outside the installer.

## Regenerate and verify locally

Use Python 3.11 or newer. The preparer needs the already collected and hashed
inputs under `.runtime/third-party-sources` and the existing evidence reports.
It does not download, execute upstream code, alter app binaries or upload.

```powershell
python scripts/prepare-ffmpeg-evidence.py
python scripts/verify-ffmpeg-scope.py
python scripts/prepare-ffmpeg-delivery.py
python scripts/verify-ffmpeg-delivery.py --report test-results/ffmpeg-source-delivery-verification.json
node scripts/package-component-assets.mjs --notices-only
node scripts/prepare-source.mjs --preview --stage-only
node scripts/check-release.mjs --local
```

Source assets are created under `release/ffmpeg-source-44902425207`. Existing
unchanged source parts are read back and reused; do not duplicate gigabytes
for every document change. The metadata archive is refreshed separately.
Recipients can use the standalone verifier without the development workspace.

The source preparer and verifier reject escaping paths, linked inputs,
duplicate member names and content/size changes. SHA256 verifies consistency
with a manifest; it does not authenticate an untrusted manifest.

## Earlier evidence

- `SOURCE_INDEX.json`: original cache inventory, source correspondence and
  retained recipes. Candidate/review-pending fields in this historical index
  are not the later license-choice or delivery result.
- `SELECTED_SCOPE.json`: stage/cache and PE-import inventory; its limitations
  intentionally prevent treating it as a final static linker map.
- `MODULE_SCOPE.md`, `BUILD_STATE.md`, `BUILD_CACHE.md`: submodules, dependency
  record, original registry sources and installed metadata.
- `RUST_NOTICE_BINDINGS.md`, `RUST_RUNTIME.md`: supplemental declarations and
  matching standard-library source.
- `PREPARATION_AND_FINAL_BUILD.md`: 22 generated LAME differences preserved
  as a 52,510-byte patch and the nine original final link commands.

The SVN comparison remains `passed: false` because the prepared LAME files
differ from pristine files. Retaining the exact prepared delta addresses that
source-delivery question without rewriting the original comparison.

The final original rav1e root lockfile is absent; all recovered registry sources
are supplied, and no generated lock is presented as original evidence.
No bit-identical FFmpeg rebuild is claimed. Recipes and exception-covered GCC
runtime evidence are supplied without asserting that every build-machine
package is a redistributed dependency. These boundaries and patent/license
conditions remain explicit in the review and source-access documents.
