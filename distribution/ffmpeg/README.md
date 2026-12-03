# FFmpeg source review evidence

This directory accompanies the local source preview. **It is not an approved
release, a complete corresponding-source bundle, or a legal clearance.** It is
deliberately excluded from the application installer and portable executable
package.

`SOURCE_INDEX.json` links the pinned FFmpeg build, cache archive hashes,
declared source revisions, verified working-tree evidence, vendored Rust
checks and notice candidates. The cache includes other platforms and disabled
GPL/nonfree variants. Their presence here does not establish that they are
linked into the selected LGPL shared build.

`notice-candidates/` retains collected upstream copyright, license, patent and
author statements, including selected leading license comments from NVIDIA
headers. The index explicitly identifies these excerpts. Do not remove
upstream notices or represent every candidate as the applicable runtime
license. Per-file exceptions, selected alternatives and the actual transitive
link graph still require review.

`additional-source-notices/` retains two separately collected source notices:
dlg's complete license and greatest's complete header containing its original
notice. The latter is explicitly marked as a source file, not a standalone
license. Their fixed source archives and hashes are in
`licenses/source-manifest.json`; these small archives are kept locally outside
the preview ZIP. These two notices are counted separately from the 1084 cache
candidates.

`build-recipes/` contains source evidence from the pinned upstream recipe.
Nuvylen does not execute these files. Container tags, system packages and Rust
tools in these recipes are not all immutable; copying a recipe does not
establish reproducibility.

The original 2,257,452,332-byte source-cache ZIP is retained separately, with
SHA256 `0b75665cb0afb3a8cb7e805f584c4f368dcd833b7a11b4e7ce798203ee04b51c`.
It is not duplicated here. The original core FFmpeg source and recipe archive
hashes remain in `licenses/source-manifest.json`.

## Repeat the local evidence checks

Use Python 3.11 or newer and a maintained Git installation. After collecting
the source archives:

```powershell
python scripts/inspect-source-cache.py <download-cache.zip>
python scripts/review-ffmpeg-sources.py
python scripts/verify-cached-git.py
python scripts/verify-ffmpeg-vendor.py
python scripts/verify-ffmpeg-svn.py
python scripts/verify-ffmpeg-tags.py
python scripts/verify-ffmpeg-prepared.py --download
python scripts/verify-ffmpeg-submodules.py
python scripts/verify-ffmpeg-build-state.py
python scripts/verify-ffmpeg-build-cache.py
python scripts/verify-ffmpeg-rust-notices.py
python scripts/prepare-ffmpeg-evidence.py
node scripts/prepare-source.mjs --preview
```

These checks never run upstream build scripts, Cargo build scripts, cached
hooks or cached Git configuration. The Git verifier creates temporary object
stores under `.runtime`, checks commit/tree hashes and tracked blob content,
and removes those temporary stores on completion.

The tag check uses anonymous HTTPS access to the declared official GitHub
repositories for OpenSSL, Mbed TLS, Vulkan-Headers and VapourSynth. It does
not use account credentials. Tag names are mutable; the observed commit and
check time are retained in the index.

The SVN check reads cached databases with SQLite in read-only mode and
compares tracked-file checksums. Xvid's declared `$Id$` expansion is normalized
only for files that declare that property. LAME has 22 differing generated
Autotools files; the pinned recipe runs `autoreconf -i` before caching.
This is consistent with regeneration, but has not established exactly which
generator inputs produced the differences. The report deliberately remains
`passed: false`, `completed: true`; an evidence collection can finish without
its contents passing source correspondence.

The prepared-source check compares 12,594 gnulib files with the declared
mirror's commit-addressed archive, and 578 retained AMF files with the upstream
Git tree's blob hashes. Only AMF's recipe-declared `Thirdparty` removal is
excluded. libiconv's declared mirror, cached HEAD and 727 verified tracked
files also match. These observations do not attest to the final build.

The submodule check handles cached `.git` pointer files and nested module
object stores without executing their configuration or fetching anything.
All 39 additional initialized module trees match their 42,475 tracked blobs.
Across the existing roots and newly inspected modules, 39 parent gitlinks
match, two use different commits and 28 are not initialized. Both different
revisions have pinned recipe replacement declarations. `MODULE_SCOPE.md`
records all 28 absent gitlinks against the selected recipe, separating disabled
tests, external dependencies, build-time source collection and remaining
uncertainty. `passed` concerns initialized working-tree contents, not every
parent revision declaration.

## Outstanding source questions

- Exact final dependency graph and license choices for the selected Windows
  shared build, including runtime and compiler support libraries.
- Final build resolution of the statically reviewed submodules and generated-file
  correspondence. libiconv/gnulib and AMF's special source preparation
  matches the declared recipe. LAME and Xvid's SVN base source locations
  and revisions match the recipe. Xvid's tracked files match after declared
  keyword expansion; LAME's generated-file differences remain recorded.
- rav1e's original source cache lacks vendored registry source. A separate
  original build layer now supplies 275 registry archives and 16,156 matching
  unpacked source files. The upstream recipe runs `cargo update cc`, and the
  final root lockfile remains absent. Its cached lockfile is insufficient
  evidence of the final build dependency state.
  Lockfile entries include optional/development/other-target packages; absence
  from the cache does not establish that all of them are linked or must ship.
- librsvg's vendored registry packages have been checked against its cached
  lockfile and per-file Cargo checksums. Declared crate licenses and enabled
  features still need to be mapped to the actual linked graph.
- The selected dependency record supplies verified embedded manifest bytes,
  exact image config and selected original layers. The installed-library
  layer supplies 134 pkg-config files and 141 library hashes. Complete image
  contents, compiler/runtime source coverage and actual link scope remain open.

`BUILD_STATE.md` describes the newly retained dependency record, the 84
selected source-cache inputs, its limitations and the next resolution path.
The generated Dockerfile and selected patches are review material, not code
executed by the app. The record has not supplied rav1e's final lockfile.
`BUILD_CACHE.md` describes the recovered registry sources, 499 additional
notice candidates and 16 installed notices. They are separate inventories;
they are not folded into the original 1084 source-cache candidates.
`RUST_NOTICE_BINDINGS.md` records 16 further notices supplementing the nine
registry packages without standalone texts, tied to fixed upstream commits
and 2,894 matching published files. This closes notice collection, not final
linked-dependency or license-choice review.

The release gate remains closed until these questions and the separate online
installation and clean-Windows acceptance work are resolved.

For the build-state gaps, obtain the original final lockfiles, actual selected
dependency/features and image provenance first. If the original state cannot
be recovered, prepare a separately reviewed replacement build with retained
sources, pinned build inputs and no dependency updates during compilation.
Do not swap the trusted FFmpeg component or drop enabled capabilities merely
to make this review pass.
