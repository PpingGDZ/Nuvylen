# Rust standard-library source evidence

Reviewed locally on 2026-12-03. This material supplements the rav1e registry
sources; it does not replace rav1e's final root Cargo.lock.

The original installed librav1e.a is 10,203,028 bytes with SHA256
`2d4761fb75981c8163d5ebd2fc540bac4742a00fa90c395ab4eabf998ba5d008`.
Its embedded identifiers name Rust 1.100.0
`(0ef1bc386 2026-11-09)` and source commit
`0ef1bc386059596dada8fb65b50425aab2ea637a`.

`RUST_RUNTIME.json` binds this library to the original installed-library
layer and two retained official distributions:

| Archive | Bytes | Role |
| --- | ---: | --- |
| rust-src-1.100.0.tar.xz | 5,943,864 | Standard-library source and vendored source |
| rust-std-1.100.0-x86_64-pc-windows-gnu.tar.xz | 28,155,148 | Upstream binary reference only |

Both distribution version files identify the same Rust commit. Fixed URLs,
sizes and SHA256 values are in `licenses/source-manifest.json`. The reference
distribution is not installed, bundled with Nuvylen or treated as a newly
trusted component.

`rust-runtime-source-notices/` retains 80 complete source notice files.
The report inventories 31 vendored source package directories and the
standard-library Cargo.lock. A package's presence in that inventory does not
establish its use by the Windows target. No separately generated
COPYRIGHT-library.html is asserted to have been collected.

Compiler identifiers and matching distribution versions are correspondence
evidence, not proof that every transformed/LTO archive member matches an
upstream object byte for byte. Later selected package licenses, the applicable
GCC runtime exception scope and full supplemental texts are recorded in
`LICENSE_REVIEW.json` and `SUPPLEMENTAL_NOTICES.json`. Source delivery includes
the rust-src archive; the binary reference distribution stays outside it.

```powershell
python scripts/verify-ffmpeg-rust-runtime.py
python scripts/prepare-ffmpeg-evidence.py
```

The checker reads archives without running upstream programs and checks each
retained notice's hash. Source archives and the reference distribution remain
outside the application package and source metadata preview. The report keeps
`releaseCleared: false`.
