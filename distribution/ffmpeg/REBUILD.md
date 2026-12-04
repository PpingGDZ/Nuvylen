# Building or modifying the retained FFmpeg component

This is a guide to the supplied source inputs and original build scripts,
not a claim that this Windows workstation has rebuilt FFmpeg or reproduced
its binary hashes. Build in a disposable Linux environment with Docker
BuildKit and the cross toolchain; do not run upstream build scripts as an
administrator on a personal Windows installation.

## Fixed inputs

- Core: `d59078794d80f5256d5def27e10bb5400a13195c`.
- Recipe: `7f2a6b1050d302144de8366afa37a75e46f326aa`.
- Target: `win64`, variant: `lgpl-shared`, add-in: `9.0`.
- Dependency run: `44902425207`.
- Full original configure arguments: `evidence/SOURCE_INDEX.json`.
- Selected stage graph and cache mount layout:
  `evidence/build-state/dependencies.Dockerfile`.
- Original final image/link commands: `evidence/FINAL_BUILD.json`.
- Core and recipe tarballs are in `upstream/`, with hashes in
  `SOURCE_DELIVERY.json`.

Extract the recipe archive into a new build workspace. Preserve its file
permissions. On Linux, recreate `.cache/downloads/` by hardlinking or copying
the 84 files from `source-cache/` under their unchanged hashed basenames.
The retained dependency Dockerfile mounts those exact basenames. The shortened
`stage.tar.xz` aliases are not needed for these explicit hashed mounts.
Do not run `download.sh` to refresh already supplied source archives.

The original Dockerfile uses a mutable `base-win64:latest` reference.
For source modification, replace it with the retained base manifest digest
`sha256:426c3b4df95e3212815c8d285196e45d3c75931b3f228394b873bbfd62ff6cd5`
if that upstream image is still available. Base/toolchain construction scripts
and `ct-ng-config` are supplied under `evidence/build-recipes/images/`.
An unavailable historical image may require rebuilding the toolchain.
No complete toolchain image or identical-build guarantee is supplied.
GCC runtime Target Code is reviewed under the applicable GCC Runtime Library
Exception, not by treating all build-machine packages as shipped libraries.

## Dependency preparation and changes

The cache contains the preferred source plus retained preparation files.
Apply changes to a separate extracted stage tree, retaining its original
license and copyright notices; update the corresponding recipe/cache mount
to your modified tree before building.

- LAME: use the prepared cache tree; do **not** apply
  `evidence/generated-source/LAME_PREPARATION.patch` to that already-prepared
  tree. The patch records differences from pristine SVN input for audit or
  reconstruction from pristine files.
- FreeType: fixed dlg source is supplied separately under `upstream/`.
  Populate `subprojects/dlg` with it before running `autogen.sh` if the
  extracted tree needs that module. The recipe's preparation copies dlg source.
- Kvazaar: fixed greatest source is supplied for preparation/testing.
  It is not asserted to be linked into the library.
- GLib/AMF/libiconv/gnulib and the four AOM/aribb24 patches: use retained
  preparation data and the exact selected stage scripts.
- Rust: `55-rustdedup.sh` modifies duplicate Rust object symbol names in
  librsvg using `objcopy`; retain this build transformation.

The complete original stage scripts and patches are included. They describe
all recorded source edits, compiler options and final installation steps.
They have not been executed during local source-delivery preparation.

## Rust package resolution

librsvg has its own lockfile, `.cargo/config` and 352 checksummed vendor
directories in the supplied cache tree. Use those vendor inputs rather than
refreshing them from the current registry.

rav1e's original recipe runs `cargo update cc` before `cargo cinstall`.
Its **final original root Cargo.lock was not retained upstream**. The supplied
275 original registry archives include the actual recovered package versions;
272 match the old lock, while `cc 1.11.2`, `find-msvc-tools 0.1.15` and
`shlex 2.0.1` account for the recorded update. The original registry inventory
and full source checksums are retained in `evidence/SOURCE_INDEX.json`.

To make a modified build, unpack these crates as a Cargo directory source,
generate `.cargo-checksum.json` from the package checksums and contained file
hashes, and configure a local `source.crates-io.replace-with` directory source.
Resolve `cc` against this supplied package set, then retain your newly generated
lockfile and compile using locked/offline resolution. Label that lock as
**newly generated**, never as recovered original evidence. The build host also
needs `cargo-c`; it is a build tool, not a Nuvylen runtime component.
The matching Rust standard-library source is in `upstream/rust-runtime/`.

## FFmpeg configure and relink

Build/install the selected dependencies with the retained scripts and
configuration. The final recipe's `build.sh` clones FFmpeg by branch, so use
your local extracted core source or a local Git mirror pinned to the above
commit instead of a moving upstream branch. Configure with the full retained
arguments, adjusting only workspace paths and the intended source changes.
Keep shared libraries enabled and GPL/nonfree options disabled for this variant.
Run the original `make` and `make install` steps in the cross-build environment.
The release's `--extra-version=20261121` can be supplied explicitly instead of
the current date when comparing version strings.

Build a compatible complete executable/DLL set and test it in an independent
directory. Source and recipes for both the executable and statically included
dependency libraries are supplied, so modifications can be rebuilt and
relinked from source. Preserve each component's license and make corresponding
modified source available under applicable copyleft terms when distributing it.
Nuvylen's own MIT application source remains independent.

Changing trusted component hashes, sizes, compression or DLL names requires
regenerating the application's component catalog and recovery assets and
rerunning media/security/package tests. Never republish modified bytes under
the original vendor SHA256 values.
