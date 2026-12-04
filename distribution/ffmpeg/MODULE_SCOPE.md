# Cached submodule scope review

Reviewed 2026-12-02 against recipe commit
`7f2a6b1050d302144de8366afa37a75e46f326aa`, for
`win64 / lgpl-shared / 9.0`. This is a static recipe/source review, not a
statement that the original final binary has been reproduced.

The subsequently collected dependency build record confirms its selected
stage declarations and source-cache mounts. `BUILD_STATE.md` and
`SOURCE_INDEX.json` retain that narrower evidence. It does not expose the
individual cached stage's final source-fetch or dependency-resolution
outcomes, so the limitations in the table below remain.

`SOURCE_INDEX.json` identifies the hashed archive and fixed parent revision
for each stage below. File paths in the evidence column refer to files inside
that archive; recipe paths refer to `build-recipes/scripts.d/`.
The separate submodule report preserves the original gitlinks even when a
source has subsequently been collected or intentionally replaced.

## Two different cached revisions

| Stage / module | Evidence | Conclusion |
| --- | --- | --- |
| `40-libpsl / list` | `50-libcurl/40-libpsl.sh` declares `SCRIPT_REPO2` and `SCRIPT_COMMIT2=ee4f2faaca9387a7cf3d433e68484b82c9542543`, then clones into `list`. The verified cached root matches that declaration. | Explicit recipe replacement for parent gitlink `e1b8015c3b2f0f4f8c18659c2480fc1a22c07b20`. |
| `45-vulkan-loader / Vulkan-Headers` | `47-vulkan/45-vulkan-loader.sh` clones `SCRIPT_REPO2` into `Vulkan-Headers` at tag `v1.4.368`. Independent tag correspondence resolves it to cached commit `88487f687f3100ebe1d3559a8a34d971ee85b977`. | Explicit recipe replacement for parent gitlink `b5c8f996196ba4aa6d8f97e52b5d3b6e70f7e4e2`. |

## All 28 gitlinks not initialized in the cache

Counts refer to parent gitlinks, so the same dlg source appears twice.
“Disabled” and “external” below describe the selected recipe's intended
build, not an independent attestation of the final build environment.

| Stage / module(s) | Count | Evidence and scope |
| --- | ---: | --- |
| `25-freetype`, `50-freetype` / `subprojects/dlg` | 2 | Each parent `autogen.sh` initializes and copies this source; each recipe runs that script during compilation. Collected the declared fixed source separately, together with its complete license. Its hash and parent commits are recorded under `supplementalSourceCollections`. Original build use remains unverified. |
| `40-nghttp2 / tests/munit` | 1 | Recipe sets `BUILD_TESTING=OFF`. Parent `CMakeLists.txt` gates the tests directory on that option. |
| `40-nghttp2 / third-party/mruby`, `third-party/neverbleed`, `third-party/urlparse` | 3 | Recipe sets `ENABLE_LIB_ONLY=ON`. Parent `CMakeLists.txt` disables apps/examples/HPACK tools and enables third-party targets only for those components; `third-party/CMakeLists.txt` gates these targets. |
| `40-nghttp3 / tests/munit` | 1 | Recipe sets `BUILD_TESTING=OFF`; parent `CMakeLists.txt` gates the tests directory. The separately initialized `lib/sfparse` was already checked and is not missing. |
| `40-ngtcp2 / tests/munit` | 1 | Recipe sets `BUILD_TESTING=OFF`; parent `CMakeLists.txt` gates tests. |
| `40-ngtcp2 / third-party/urlparse` | 1 | Recipe sets `ENABLE_LIB_ONLY=ON`. Parent `CMakeLists.txt` finds Libev/Libnghttp3 and builds examples only outside library-only mode; `third-party/CMakeLists.txt` gates urlparse on those dependencies being found. This conclusion assumes the clean configuration expressed by the recipe, not unrecorded injected cache variables. |
| `45-pcre2 / deps/sljit` | 1 | `configure.ac` defaults `enable_jit=no`; recipe does not enable JIT. This source supports the optional JIT implementation. |
| `45-vmaf / libvmaf/subprojects/pthread-win32` | 1 | `libvmaf/meson.build` selects the bundled project only for the MSVC compiler. The selected recipe uses the cross toolchain; its declared configuration is GCC/MinGW. Actual compiler/image provenance is a separate open question. |
| `50-avisynth / filesystem` | 1 | `50-avisynth.sh` rejects `VARIANT=lgpl*`. The selected FFmpeg configuration disables AviSynth. This cached variant is outside the selected build. |
| `50-kvazaar / greatest` | 1 | Parent `autogen.sh` initializes all modules before `autoreconf`. Collected the fixed greatest source and its complete header containing the original notice. `tests/Makefile.am` uses `check_PROGRAMS`; the recipe runs `make` and `make install`, without `make check`. Keep it as build-support/test source, not a claimed linked runtime library. |
| `50-libbluray / contrib/libudfread` | 1 | Recipe declares the separate `libudfread` dependency. Parent `meson.build` requires external `libudfread >= 1.2.0`; the separately cached `45-libudfread` declares version `1.2.0` and fixed commit `b0bc6957e7e07d5f35391f210596d9eb71cffdd9`. This records the intended external dependency, not an observed final Meson resolution. |
| `50-libjxl / testdata`, `third_party/googletest` | 2 | Recipe sets `BUILD_TESTING=OFF`. Parent `CMakeLists.txt` gates testdata validation and `third_party/testing.cmake` gates GoogleTest on that option. |
| `50-libjxl / third_party/brotli`, `third_party/lcms` | 2 | Recipe declares separate brotli/lcms2 dependencies and forces system Brotli/LCMS2. `third_party/CMakeLists.txt` selects the external packages under those options. The separate cached sources remain in the source index. |
| `50-libjxl / third_party/libpng`, `third_party/zlib`, `third_party/sjpeg`, `third_party/skcms` | 4 | Recipe disables bundled libpng, sjpeg and skcms. Parent `third_party/CMakeLists.txt` gates these bundled targets; bundled zlib is under the libpng bundling branch. Any external PNG/zlib libraries are a separate dependency, not evidence that these submodules are needed. |
| `50-libjxl / third_party/libjpeg-turbo` | 1 | Reviewed all cached CMake/preparation inputs: references occur only in `.gitmodules`, `deps.sh` and `tools/scripts/install_deps.sh`, never in CMake inputs. The pinned recipe initializes Highway only and invokes neither helper script; tools and JPEGLI are disabled. This module is outside the selected build. Full inspected-file hashes are in `SUPPLEMENTAL_NOTICES.json`. |
| `50-snappy / third_party/benchmark`, `third_party/googletest` | 2 | Recipe explicitly disables tests, benchmarks and fuzzing. These testing dependencies are outside those selected targets. |
| `50-srt / submodules/abi-compliance-checker` | 1 | Source references identify the separate `scripts/abi-check.tcl` maintenance tool and ABI workflow. The selected recipe invokes normal CMake/build/install and does not invoke that tool. This records its maintenance role; it does not attest to all upstream CI activity. |
| `99-librsvg / librsvg-rebind/gir`, `librsvg-rebind/gir-files` | 2 | Parent `librsvg-rebind/README.md` and `regen.sh` use these for explicit binding regeneration. `Cargo.toml` excludes the gir generator from the workspace. The selected recipe disables introspection/vala and does not call `regen.sh`. Regeneration inputs may still be useful supporting source and are not asserted to be runtime libraries. |

## Remaining limits

The table accounts for the cache declarations without labeling all absent
modules as missing runtime source. Later local license selections, prepared
source deltas and the source-superset delivery are recorded in
`LICENSE_REVIEW.json`, `SOURCE_ACCESS.md` and `REBUILD.md`.
An exact retained static-link graph and rav1e's original final root lockfile
are not claimed. Public source access, final packaging and Windows/online
acceptance remain separate release conditions.
