# Supplemental Rust notice correspondence

Reviewed locally on 2026-12-02. This closes the standalone-notice collection
gap for nine packages in the recovered rav1e registry layer. It does not
approve release or assert that all nine were compiled or linked.

`scripts/verify-ffmpeg-rust-notices.py` verifies the pinned original layer,
the nine original registry archives and eight fixed upstream source archives.
It compares 2,894 published files byte for byte, including original manifests,
Rust code and WinAPI import archives. It retains 16 complete notice texts
under `rust-upstream-notices/`. No upstream code or build script is executed.

| Package | Upstream commit | Correspondence |
| --- | --- | --- |
| anes 0.1.6 | 378ac7461ecac29fde9e10df7b08359d1315a9ad | Packaged VCS commit; `anes/` workspace files |
| difflib 0.4.0 | f035fb8e656f27119e23eca9d5b996df14f3885e | All seven non-generated package files match; no packaged VCS metadata |
| profiling 1.0.16 | 0ba524064aae5b4972e6be3424a2acb316f93ba3 | Packaged VCS commit and workspace files |
| profiling-procmacros 1.0.16 | 0ba524064aae5b4972e6be3424a2acb316f93ba3 | Packaged VCS commit and workspace files |
| simd_helpers 0.1.0 | ca1a2f84aa386d758e98f8a609d990263932fb85 | Packaged VCS commit and all original source files |
| valuable 0.1.1 | 9efc29b6e58cef28f6566a47aa7e142a55fead77 | Packaged VCS commit and workspace files |
| winapi-i686-pc-windows-gnu 0.4.0 | 9497609ef44cc9bcd16cd2411c0ee6ccaf5483aa | All 1,390 non-generated package files match |
| winapi-x86_64-pc-windows-gnu 0.4.0 | 9497609ef44cc9bcd16cd2411c0ee6ccaf5483aa | All 1,419 non-generated package files match |
| wit-bindgen-rt 0.39.0 | f2393e6e98fa5f9236cac580db8a3fc9de6a4b70 | Packaged VCS commit and workspace files |

The original simd_helpers commit declares MIT but contains no license text.
Its next commit, `82040194cd05affb060bf94d6f19f82a771d07fb`, adds only
`LICENSE`; every pre-existing file is unchanged. The retained MIT notice
comes from that commit, with this distinction recorded in the report.

Cargo-normalized manifests and `.cargo_vcs_info.json` are packaging metadata,
not compared to upstream source files. Original `Cargo.toml.orig` files are
compared to upstream manifests. Four package-only Cargo.lock files are
recorded separately; they are not substituted for rav1e's missing final lock.
Workspace README files are matched to their actual root location where needed.

Upstream repositories, fixed commit URLs, archive sizes and SHA256 values
are pinned in `licenses/source-manifest.json > supplementalRustNoticeSources`.
The result is embedded in `SOURCE_INDEX.json > supplementalEvidence >
rustUpstreamNotices`, bound to the build-cache report SHA256.
The eight upstream archives total 10,441,554 bytes and remain local;
the preview contains only the selected notices and correspondence report.

All original alternative license texts are retained. This collection does not
choose license alternatives for the final linked dependency graph, prove
complete corresponding-source availability, or replace the other open
FFmpeg source and distribution checks.
