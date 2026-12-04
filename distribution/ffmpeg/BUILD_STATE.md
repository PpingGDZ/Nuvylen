# Selected dependency build record

Reviewed locally on 2026-12-03. No application binary was changed.

## What is now retained

The upstream run `44902425207`, dependency job `136842541121`, exported
`FFmpeg-Builds~FFmpeg-Builds~DDAZVZ.dockerbuild`, artifact `14706857271`.
The downloaded record is 281,121 bytes with SHA256
`981f20d14342c8cbdaeeff6fb920e92a60ce2af2c5f3f5b727dd1606b32640c9`.
The raw record stays outside the source preview because it includes runner
and tracing metadata. The preview keeps only the selected build information.

`scripts/verify-ffmpeg-build-state.py` reads this record without extracting
or executing it. It verifies the pinned file, all six embedded OCI blob
hashes, descriptor sizes, recipe revision, build identity, selected target
and graph/source mounts. The report is included under
`SOURCE_INDEX.json > supplementalEvidence > dependencyBuildRecord`.
`build-state/dependencies.Dockerfile` is the exact generated Dockerfile
retained in the record. It is evidence only, not a Nuvylen install script.

The record selects `win64 / lgpl-shared / 9.0`, recipe
`7f2a6b1050d302144de8366afa37a75e46f326aa`. Its 89 stage declarations
reference 84 source archives in the previously verified 129-archive cache.
The other 45 archives are not mounted by this selected dependency graph;
that does not make every file in the selected 84 archives a linked input.
The local build context agrees with the graph's source mounts. The preview
also retains and hashes the selected recipe inputs, including
`util/run_stage.sh` and four AOM/aribb24 patches previously absent from
the review directory.

The recorded result dependency-image manifest is embedded and verified:
`sha256:525e8fcf0928fe41392098aa362c441e867b27c76787ae055e4742564c8a9cfb`.
Its resolved base image is
`sha256:426c3b4df95e3212815c8d285196e45d3c75931b3f228394b873bbfd62ff6cd5`.
The report retains the result config/layer descriptors. The exact config
blob has now been recovered and its hash/size match the embedded manifest.
Its environment agrees with the exporter representation, but the exporter
rootfs lists only the first 13 of the exact config's 17 layers. These are
not interchangeable representations. Two selected filesystem layers and
the cache config are also recovered; see `BUILD_CACHE.md`. The complete
image has not been collected.

The record reports 277 completed steps, 269 served from upstream cache,
and `resolvedDependencies: false` in its completeness metadata. Embedded
provenance is not an independently verified signature or proof that the
final FFmpeg executable was reproduced.

## Historical build-state limits

The subsequent original-log review now connects the dependency manifest
through the merge job to the index pulled by the final job. Nine final link
commands and their requested libraries are retained in `FINAL_BUILD.json`.
LAME's exact prepared-source delta and matching Rust standard-library source
are also retained; see `PREPARATION_AND_FINAL_BUILD.md` and `RUST_RUNTIME.md`.
These records supplement the dependency record rather than replacing it.

- The recorded rav1e execution uses the known source archive and recipe,
  but the recipe updates `cc` before compilation. Its original layer now
  supplies 275 registry archives and matching unpacked source. This
  recovers source missing from the original download cache, but the final
  root Cargo.lock and enabled feature/link graph remain absent. The three
  archive identities added relative to the old lock were also checked
  against separately downloaded registry archives.
- `cachedUninitializedModuleScope` identifies which previously recorded
  absent modules have stages declared here. It does not establish the
  outcome of each stage's build-time source fetch.
- No exact retained archive-member map or complete toolchain image is claimed.
  The LAME preparation delta and compiler identifiers are retained separately.

## Local source-delivery resolution

The later review uses a conservative complete selected-source superset rather
than requiring every static linker member to be identified. `LICENSE_REVIEW.json`
records stage and Rust package license selections, the applicable GCC runtime
exception scope, full notice conditions and explicit limits.
`SUPPLEMENTAL_NOTICES.json` resolves the selected libjxl optional module scope
and remaining vendor notice bindings. `SOURCE_ACCESS.md` and `REBUILD.md`
provide delivery and modification instructions.

The original final rav1e root lockfile remains absent; the original 275 registry
archives and update/build recipe are supplied. No newly generated lockfile or
bit-identical build is represented as original evidence. Full source attachments
must still be made publicly accessible with the matching component release.
Final binary packaging and Windows/online acceptance are separate checks.
