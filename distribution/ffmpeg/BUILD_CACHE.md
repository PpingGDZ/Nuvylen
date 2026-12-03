# Recovered original dependency-layer evidence

Reviewed locally on 2026-12-02. No executable or component hash was changed.
These files are review materials, not an approved release.

## Binding to the selected build

Although the old GHCR manifest endpoint returned `MANIFEST_UNKNOWN`,
selected digest-addressed blobs remained accessible using an anonymous
repository pull token. No GitHub account credential or browser cookie
was sent. Tokens and redirected URLs are not retained in this preview.

The four recovered blobs are pinned under
`licenses/source-manifest.json > upstreamBuild > dependencyBuildRecord >
supplementalBlobs`. They total 190,675,376 bytes:

| Blob | Bytes | Binding |
| --- | ---: | --- |
| Exact image config | 17,481 | Embedded result-manifest config descriptor |
| Build-cache config | 134,348 | Config digest in the pinned build-status blob |
| rav1e execution layer | 99,108,059 | Direct `step89:0` provenance descriptor and unique matching cache-result chain |
| Installed `/opt/ffbuild` layer | 91,415,488 | Embedded result-manifest layer descriptor |

`scripts/verify-ffmpeg-build-cache.py` checks the blob hashes and sizes,
cache parent references and cycles, and the direct execution/layer binding.
It reads bounded tar members without extracting or running source, Cargo,
container scripts, hooks or libraries. The complete container is not downloaded.

## Recovered Rust sources

The rav1e layer contains 275 `.crate` archives plus their unpacked registry
source. Every archive matches its checksum in the layer's sparse registry
index; 16,156 unpacked source files match the archive bytes. The index is
from the same layer and is not an independent registry signature.

Of these archives, 272 also match the original source-cache lock checksums.
The old `cc 1.2.26` archive is absent. The layer instead retains `cc 1.11.2`,
`find-msvc-tools 0.1.15` and `shlex 2.0.1`; all three also match independent
HTTPS downloads from `static.crates.io`. Those three downloads total
201,665 bytes and remain local. They confirm archive identity, not
which packages were compiled or linked.

The root rav1e source directory was deleted by `run_stage` after compilation.
Its final root Cargo.lock was not recovered. Lockfiles packaged inside
individual dependency crates are not substituted for it.

The preview retains 499 complete notice candidates from these archives in
`rav1e-registry-notices/`. The full original crate archives remain in the
local layer and are not replaced by the notices. The following nine
archives lacked a standalone notice candidate in the registry archive:

- anes 0.1.6
- difflib 0.4.0
- profiling 1.0.16
- profiling-procmacros 1.0.16
- simd_helpers 0.1.0
- valuable 0.1.1
- winapi-i686-pc-windows-gnu 0.4.0
- winapi-x86_64-pc-windows-gnu 0.4.0
- wit-bindgen-rt 0.39.0

These nine notice gaps have since been supplemented from fixed upstream
commits: 2,894 published files match and 16 complete notices are retained.
See `RUST_NOTICE_BINDINGS.md` for version binding, packaging exclusions and
the subsequent license-only commit used for simd_helpers. Final license/link
scope remains open.

Optional, development and other-target packages are included in this
inventory. Retained source does not establish that every package is linked.
Declared crate licenses and index dependency declarations are review inputs.

## Installed-library metadata

The original final dependency image supplies 134 pkg-config files,
141 library file hashes and 16 complete installed notice candidates.
The preview keeps only the pkg-config files and notices under `build-state/`.
It does not include executable libraries or the filesystem layer.

Pkg-config requirements help trace transitive dependencies but do not form
an actual FFmpeg linker map. Some versions are development labels or
`unknown`; those values are retained as recorded rather than guessed.
Library SHA256 values identify original installed inputs for later comparison.

The report is included under
`SOURCE_INDEX.json > supplementalEvidence > selectedBuildLayers`.
It deliberately keeps `releaseCleared: false`. Final dependency/license
scope, generated-file correspondence, compiler/runtime source coverage
and the source distribution channel still need review. This collection
does not require changing the trusted binary or removing codec support.
