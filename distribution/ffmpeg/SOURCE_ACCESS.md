# FFmpeg source access / 对应源码获取说明

Source materials prepared on 2026-12-03. The matching component release below
is the distribution location. Until every listed asset has been published
and anonymously verified, this preparation alone is not online availability.

Nuvylen's own code remains MIT, Copyright (c) 2026 pingping. FFmpeg and its
dependencies retain their respective licenses; see `LICENSE_REVIEW.json` and
the full original notices. FFmpeg is n9.0.2-61-gd59078794d-20261121,
LGPL v3 or later, core revision `d59078794d80f5256d5def27e10bb5400a13195c`.

## Files for developers

The distribution location is the matching component release at
https://github.com/PpingGDZ/Nuvylen-components/releases/tag/components-33915ef01aea .
This location is for the currently pinned component catalog.
Future component sets must
carry their own matching source link and retained source assets.

Download **every** `Nuvylen-FFmpeg-source-44902425207-partNN.zip`, the
`Nuvylen-FFmpeg-source-44902425207-metadata.zip`, `SOURCE_DELIVERY.json` and
`SHA256SUMS.txt` from that same release. These are independent standard ZIP
archives, not a proprietary multipart archive. Keep all files in one folder.
The exact part count, names, sizes and SHA256 values are in
`SOURCE_DELIVERY.json`; do not guess a part count from this document.

Run the standalone `verify-ffmpeg-delivery.py` from the metadata ZIP:

```text
python verify-ffmpeg-delivery.py /path/to/source-assets
```

The verifier reads every archived file and checks its digest without extracting
or executing third-party code. SHA256 detects changes relative to the supplied
manifest; obtain the manifest and checksums from the trusted project release.

Extract all ZIPs into one **new** folder. They provide:

| Directory | Contents |
| --- | --- |
| `source-cache/` | 84 original prepared dependency archives, preserving source/build inputs |
| `rav1e-registry/` | 275 original registry source archives recovered from the build layer |
| `upstream/` | Fixed FFmpeg/recipe sources, supporting modules, supplemental notice sources and matching Rust standard-library source |
| `evidence/` | Recipe, modifications, revision correspondence, full notices and limitations |
| `binary-notices/` | Notices and license selections to accompany binary downloads |

See `REBUILD.md` for configuration, source layout and modification/relinking.
The source includes optional, test and other-target dependencies as a
conservative superset. Presence in the source package is not a claim that the
Windows binaries link every package.

## Ordinary users / 普通用户

These source archives are for inspecting or modifying third-party components.
**They are not required to install, start or use Nuvylen**, and the application
does not download them during component setup.

普通用户只需安装版或免安装版，以及程序首次启动时需要的运行组件。
这组源码附件不放入安装包，也不会自动下载。许可证及源码获取说明会随发行包保留。

## Rights and scope

You may modify and rebuild LGPL-covered libraries under their licenses.
Nuvylen does not impose a reverse-engineering restriction on debugging those
modifications. FFmpeg runs as a separate executable with shared DLLs. The
original executables and a compatible rebuilt set of DLLs can be used in an
independent folder; do not mix DLLs with incompatible ABI versions.

The application verifies vendor component hashes for safe automatic
installation. This does not relicense the libraries or forbid modification.
To integrate a modified component into your own Nuvylen build, use the MIT
application source and generate your own reviewed component catalog/assets.
Do not disable verification for downloads from the public vendor feed.

Source compilation instructions and retained inputs are provided; an original
final rav1e lockfile and a bit-identical rebuild are not claimed. The full
source registry and original update/build recipe are supplied instead.
Copyright licenses do not confer every possible codec patent right.

## Maintainer release condition

No binary/component release may be described as source-complete online until
every asset listed in `SOURCE_DELIVERY.json` is actually accessible without
authentication. Put a direct source-release link beside component downloads,
include this document and binary notices in installer/portable/recovery
distributions, and retain the exact source set for every distributed component
version. A temporary Actions artifact or moving upstream link is not the sole
source-delivery mechanism.
