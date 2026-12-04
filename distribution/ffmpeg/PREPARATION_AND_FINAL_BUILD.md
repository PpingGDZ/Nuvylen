# Prepared source and original final build evidence

Reviewed locally on 2026-12-03 for the pinned Windows LGPL shared FFmpeg
component. No application component, trusted hash or download behavior changed.

## LAME preparation

`generated-source/LAME_PREPARATION.json` binds the source cache and recipe to
the retained SVN preparation. Of 481 tracked files, 459 match the pristine
SVN content and 22 differ: 20 Makefile.in files, configure and aclocal.m4.
The exact 52,510-byte delta is in `generated-source/LAME_PREPARATION.patch`.
Eight untracked preparation files are inventoried separately.

The recipe declares `autoreconf -i`. Generator banners classify the changed
files; they do not prove that a specific generator invocation was reproduced.
The original SVN comparison therefore keeps its failed correspondence result.
Preserve the original prepared cache and patch as distinct evidence.

## Original build chain

`FINAL_BUILD.json` records hashed, bounded fragments from the upstream jobs
in run 44902425207:

| Job | Evidence |
| --- | --- |
| 136842541121 | Dependency image export |
| 136843596671 | Copy of that manifest and publication of the merged index |
| 136844601630 | Pull of the merged index and final FFmpeg link commands |

The dependency manifest is
`sha256:525e8fcf0928fe41392098aa362c441e867b27c76787ae055e4742564c8a9cfb`.
The merged and subsequently pulled index is
`sha256:dfa435d7b5ecfa053b0e1c98ac2ab404e09b7517c5f74b17e88d4aab7102dcdd`.
This is correspondence in original logs, not independent signed attestation.

The report records nine cross-compiler link commands for seven shared
libraries, ffmpeg_g.exe and ffprobe_g.exe. It retains 158 distinct requested
library flags, command hashes, explicit archive basenames and matching
installed pkg-config metadata. It excludes unshipped ffplay.

Requested library flags are not a map of retained object/archive members.
Optional features, license alternatives and compiler runtime coverage still
require review. The logs alone do not establish full source or license
clearance. Raw logs and temporary authorization URLs stay outside the source
preview and user packages; only selected metadata is retained here.

## Repeat

```powershell
python scripts/verify-ffmpeg-generated.py
python scripts/verify-ffmpeg-final-build.py
python scripts/prepare-ffmpeg-evidence.py
```

Inputs must be collected under the local paths listed by the reports first.
These checks parse data; they never execute recovered commands or recipes.
Their successful results deliberately retain `releaseCleared: false`.
