"""Retain selected facts from original job logs without distributing raw logs.

Commands are parsed as data and never executed. Linker arguments identify
requested libraries, not the final archive members retained by the linker.
"""
import hashlib
import importlib.util
import json
from pathlib import Path, PurePosixPath
import re
import shlex

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location(
    "ffmpeg_scope", ROOT / "scripts/verify-ffmpeg-scope.py")
scope = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scope)

PINS = {
    "finalHead": (136844601630, "job-136844601630-head.log", 262144,
                  "d21684f4627ee4bf08220cd7c0f0161946a960accbce31a069ea9f9a3dfb583e"),
    "finalTail": (136844601630, "job-136844601630-tail512.log", 524288,
                  "c11ef9fb9290b0b6aa84f3ac9eb994209680a1ae26efd32e2068f30528a64f36"),
    "imageMerge": (136843596671, "job-136843596671-tail512.log", 158554,
                   "833dbfea40af4356496e7ba5661909542e375e51f5ad3ab73b7c8b10abfe2e99"),
    "dependencyTail": (136842541121, "job-136842541121-tail.log", 262144,
                       "07d820eafcd8975f5dd7b6a75f528fa7ab1ec63283e4d21f68f9b93d39ad779f"),
}
IMAGE = "ghcr.io/ffmpeg-builds/ffmpeg-builds/win64-lgpl-shared-9.0"
DEPENDENCY_DIGEST = "sha256:525e8fcf0928fe41392098aa362c441e867b27c76787ae055e4742564c8a9cfb"
INDEX_DIGEST = "sha256:dfa435d7b5ecfa053b0e1c98ac2ab404e09b7517c5f74b17e88d4aab7102dcdd"
OUTPUTS = {
    "libavutil/avutil-61.dll", "libswresample/swresample-7.dll",
    "libswscale/swscale-10.dll", "libavcodec/avcodec-63.dll",
    "libavformat/avformat-63.dll", "libavfilter/avfilter-12.dll",
    "libavdevice/avdevice-63.dll", "ffmpeg_g.exe", "ffprobe_g.exe",
}


def link_command(line):
    """Accept only one logged cross-GCC final link, excluding compilation/strip."""
    match = re.fullmatch(
        r"\d{4}-\d\d-\d\dT[\d:.]+Z (x86_64-w64-mingw32-(?:gcc|g\+\+) .+)", line)
    if not match:
        return None
    tokens = shlex.split(match[1])
    if "-c" in tokens or "-o" not in tokens:
        return None
    if tokens.count("-o") != 1 or tokens.index("-o") == len(tokens) - 1:
        raise ValueError("Ambiguous final link output.")
    output = tokens[tokens.index("-o") + 1]
    if output not in OUTPUTS:
        return None
    libraries = []
    for token in tokens:
        if token.startswith("-l") and token != "-l":
            library = token[2:]
            if not re.fullmatch(r":?[A-Za-z0-9_.+-]+", library):
                raise ValueError("Unexpected library name.")
            libraries.append(library)
    if not libraries:
        raise ValueError("Missing final link library arguments.")
    archives = sorted({
        PurePosixPath(token).name for token in tokens
        if token.startswith("/opt/ct-ng/") and token.endswith(".a")
    })
    return {
        "output": output, "compilerDriver": tokens[0], "shared": "-shared" in tokens,
        "commandSha256": hashlib.sha256(match[1].encode()).hexdigest(),
        "libraries": sorted(set(libraries)), "explicitToolchainArchives": archives,
        "staticLibgccRequested": "-static-libgcc" in tokens,
        "staticLibstdcxxRequested": "-static-libstdc++" in tokens,
    }


def verify():
    manifest = json.loads(scope.checked_path("licenses/source-manifest.json").read_bytes())
    upstream = manifest["upstreamBuild"]
    build = json.loads(scope.checked_path("test-results/ffmpeg-build-state.json").read_bytes())
    if (upstream["runId"] != 44902425207 or upstream["buildJobId"] != 136844601630 or
            build["recipeCommit"] != upstream["recipeCommit"] or
            not build["passed"] or build["sourceCacheSha256"] != upstream["sourceCache"]["sha256"]):
        raise ValueError("Unexpected selected build.")
    logs, inputs = {}, {}
    for name, (job, filename, size, expected) in PINS.items():
        relative = ".runtime/third-party-sources/build-state-44902425207/" + filename
        data = scope.checked_path(relative).read_bytes()
        if len(data) != size or hashlib.sha256(data).hexdigest() != expected:
            raise ValueError("Original log fragment changed.")
        logs[name] = data.decode("utf-8")
        inputs[name] = {
            "jobId": job, "bytes": size, "sha256": expected,
            "upstreamPage": f"https://github.com/FFmpeg-Builds/FFmpeg-Builds/actions/runs/{upstream['runId']}/job/{job}",
            "localFile": relative,
            "scope": "full-job-log" if name == "imageMerge" else "bounded-job-log-fragment",
        }
    recipe = upstream["recipeCommit"]
    if (recipe not in logs["finalHead"] or
            "Complete job name: Build ffmpeg (win64, lgpl-shared 9.0)" not in logs["finalHead"] or
            "License: LGPL version 3 or later" not in logs["finalHead"]):
        raise ValueError("Final job identity or configure license differs.")
    if (f"exporting manifest {DEPENDENCY_DIGEST}" not in logs["dependencyTail"] or
            f"copying {DEPENDENCY_DIGEST} from {IMAGE}:latest-x86 to {IMAGE}"
            not in logs["imageMerge"] or
            f"pushing {INDEX_DIGEST} to {IMAGE}:latest" not in logs["imageMerge"] or
            f"Digest: {INDEX_DIGEST}" not in logs["finalHead"]):
        raise ValueError("Dependency image / merged index / final pull chain differs.")
    commands = [
        parsed for line in logs["finalTail"].splitlines()
        if (parsed := link_command(line)) is not None
    ]
    if len(commands) != len(OUTPUTS) or {c["output"] for c in commands} != OUTPUTS:
        raise ValueError("The original log does not contain all nine expected final links.")
    metadata_path = "test-results/ffmpeg-build-cache.json"
    metadata_bytes = scope.checked_path(metadata_path).read_bytes()
    metadata = json.loads(metadata_bytes)
    if (not metadata["passed"] or metadata["recipeCommit"] != recipe or
            metadata["sourceCacheSha256"] != upstream["sourceCache"]["sha256"]):
        raise ValueError("Installed-library evidence differs.")
    flags = sorted({library for command in commands for library in command["libraries"]})
    matches = {flag: [] for flag in flags}
    for entry in metadata["installedLibraries"]["pkgconfigFiles"]:
        source = scope.checked_path("distribution/ffmpeg/" + entry["file"]).read_bytes()
        if len(source) != entry["bytes"] or hashlib.sha256(source).hexdigest() != entry["sha256"]:
            raise ValueError("Retained installed-library metadata changed.")
        declared = {
            flag for key in ("Libs", "Libs.private") for value in entry["fields"].get(key, [])
            for flag in re.findall(r"(?:^|\s)-l(:?[A-Za-z0-9_.+-]+)", value)
        }
        for flag in declared & matches.keys():
            matches[flag].append(entry["file"])
    result = {
        "schemaVersion": 1, "passed": True, "releaseCleared": False,
        "scope": "original-image-chain-and-final-link-arguments-not-linked-object-map",
        "runId": upstream["runId"], "recipeCommit": recipe,
        "sourceCacheSha256": upstream["sourceCache"]["sha256"],
        "logInputs": inputs, "installedMetadataReportSha256": hashlib.sha256(metadata_bytes).hexdigest(),
        "imageChain": {
            "dependencyManifestDigest": DEPENDENCY_DIGEST,
            "mergedIndexDigest": INDEX_DIGEST,
            "finalJobPulledIndexDigest": INDEX_DIGEST,
            "basis": "original dependency export, merge copying/pushing and final pull log entries",
        },
        "configureLicense": "LGPL version 3 or later",
        "links": sorted(commands, key=lambda c: c["output"]),
        "requestedLibraryCount": len(flags),
        "requestedLibraries": [{"library": flag, "matchingPkgconfigFiles": matches[flag]} for flag in flags],
        "limitations": [
            "Raw logs and temporary download URLs stay local; only selected facts are distributed.",
            "Collected log hashes pin these copies; GitHub job logs are not a cryptographic build signature.",
            "The old registry manifest is unavailable; the image chain is established by the retained original logs.",
            "A requested library can be discarded by the linker; these arguments are not a member-level link map.",
            "Pkg-config matches do not by themselves decide applicable licenses or resolve system/toolchain libraries.",
            "Final Cargo features, license choices and compiler/runtime source review remain separate.",
        ],
    }
    encoded = json.dumps(result, indent=2) + "\n"
    scope.checked_path("test-results/ffmpeg-final-build.json").write_text(encoded, "utf-8")
    scope.checked_path("distribution/ffmpeg/FINAL_BUILD.json").write_text(encoded, "utf-8")
    print(json.dumps({
        "passed": True, "releaseCleared": False, "finalLinkCommands": len(commands),
        "requestedLibraryCount": len(flags), "imageChainMatches": True,
    }, indent=2))


if __name__ == "__main__":
    verify()
