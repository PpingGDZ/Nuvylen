"""Collect matching Rust library source notices as data; never install Rust.

The retained rav1e archive's version/source identifiers bind this collection
to a Rust revision. This is not a byte-identical runtime rebuild attestation.
"""
import hashlib
import importlib.util
import json
from pathlib import Path, PurePosixPath
import re
import tarfile
import tomllib

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location(
    "ffmpeg_build_cache", ROOT / "scripts/verify-ffmpeg-build-cache.py")
cache = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cache)
COMMIT = "0ef1bc386059596dada8fb65b50425aab2ea637a"
VERSION = "1.100.0 (0ef1bc386 2026-11-09)"
NOTICE = re.compile(r"^(?:licen[cs]e|copying|copyright|notice|authors)(?:[._-].*)?$", re.I)
PINS = {
    "source": (5943864, "107afa7819b500c573b21a160b08f1a20bc2dfd99550717e1ffbbdb09da7ec6e"),
    "referenceDistribution": (28155148, "f96259e34f86f270d75944cfd870b40003c9601678269a2751708e5a0000ab06"),
}


def archive_inputs(manifest):
    entries = manifest["supplementalRustRuntimeSources"]
    paths = {}
    for name, (size, expected) in PINS.items():
        entry = entries[name]
        path = cache.state.local_path(".runtime/third-party-sources/" + entry["file"])
        if (entry["size"] != size or entry["sha256"] != expected or entry["commit"] != COMMIT or
                path.stat().st_size != size):
            raise ValueError("Rust distribution pin changed.")
        with path.open("rb") as stream:
            if cache.digest_stream(stream) != expected:
                raise ValueError("Retained Rust distribution changed.")
        paths[name] = path
    return entries, paths


def verify():
    manifest = json.loads(cache.state.local_path("licenses/source-manifest.json").read_bytes())
    entries, paths = archive_inputs(manifest)
    build_bytes = cache.state.local_path("test-results/ffmpeg-build-cache.json").read_bytes()
    build = json.loads(build_bytes)
    pin = manifest["upstreamBuild"]["dependencyBuildRecord"]["supplementalBlobs"]["installedLibrariesLayer"]
    layer = cache.state.local_path(".runtime/third-party-sources/" + pin["file"])
    if (not build["passed"] or build["blobs"]["installedLibrariesLayer"]["sha256"] != pin["sha256"] or
            layer.stat().st_size != pin["size"]):
        raise ValueError("Installed runtime layer identity differs.")
    with layer.open("rb") as stream:
        if cache.digest_stream(stream) != pin["sha256"]:
            raise ValueError("Installed runtime layer changed.")
    identity, = [
        entry for entry in build["installedLibraries"]["installedLibraryFiles"]
        if entry["sourcePath"] == "opt/ffbuild/lib/librav1e.a"
    ]
    runtime = None
    with tarfile.open(layer, "r|gz") as tar:
        for member in cache.members(tar):
            if member.name == identity["sourcePath"]:
                runtime = cache.small_read(tar, member, 16 * 1024**2)
                break
    if (runtime is None or len(runtime) != identity["bytes"] or
            hashlib.sha256(runtime).hexdigest() != identity["sha256"] or
            ("rustc version " + VERSION).encode() not in runtime or
            ("/rustc/" + COMMIT + "/library/").encode() not in runtime):
        raise ValueError("Retained library does not contain the reviewed Rust identity.")
    notices, packages, versions, locks = [], {}, {}, []
    for name, archive in paths.items():
        root = "rust-src-1.100.0" if name == "source" else "rust-std-1.100.0-x86_64-pc-windows-gnu"
        observed = {}
        with tarfile.open(archive, "r|xz") as tar:
            for member in cache.members(tar, max_bytes=512 * 1024**2):
                parts = PurePosixPath(member.name).parts
                if parts[0] != root:
                    raise ValueError("Rust archive root differs.")
                relative = "/".join(parts[1:])
                if relative in {"git-commit-hash", "version"}:
                    observed[relative] = cache.small_read(tar, member, 200).decode("ascii").strip()
                if name != "source" or not member.isfile():
                    continue
                if NOTICE.fullmatch(parts[-1]):
                    data = cache.small_read(tar, member)
                    if not data:
                        raise ValueError("Empty runtime notice.")
                    retained = cache.retain("rust-runtime-source-notices/" + relative, data)
                    notices.append({"sourcePath": member.name, **retained})
                if relative.endswith("/library/Cargo.lock"):
                    data = cache.small_read(tar, member)
                    lock = tomllib.loads(data.decode("utf-8"))
                    locks.append({
                        "sourcePath": member.name, "sha256": hashlib.sha256(data).hexdigest(),
                        "packages": [{"name": p["name"], "version": p["version"],
                                      "source": p.get("source"), "checksum": p.get("checksum")}
                                     for p in lock["package"]],
                        "scope": "upstream-standard-library-lock-not-rav1e-final-lock",
                    })
                if "/library/vendor/" in relative and relative.endswith("/Cargo.toml"):
                    suffix = relative.split("/library/vendor/", 1)[1]
                    if suffix.count("/") == 1:
                        package = tomllib.loads(cache.small_read(tar, member).decode("utf-8"))["package"]
                        packages[suffix.split("/")[0]] = {
                            key: package.get(key) for key in ("name", "version", "license", "license-file")
                        }
        if observed != {"git-commit-hash": COMMIT, "version": VERSION}:
            raise ValueError("Official Rust source/reference version differs from the original library.")
        versions[name] = observed
    if len(notices) != 80 or len(packages) != 31 or len(locks) != 1:
        raise ValueError("Rust source/notice inventory differs from the reviewed collection.")
    if not any(n["sourcePath"].endswith("/library/compiler-builtins/LICENSE.txt") for n in notices):
        raise ValueError("Compiler builtins notice is missing.")
    result = {
        "schemaVersion": 1, "passed": True, "releaseCleared": False,
        "scope": "original-library-Rust-identifiers-and-matching-standard-library-source-notices",
        "runId": manifest["upstreamBuild"]["runId"],
        "recipeCommit": manifest["upstreamBuild"]["recipeCommit"],
        "buildCacheReportSha256": hashlib.sha256(build_bytes).hexdigest(),
        "originalInstalledLayerSha256": pin["sha256"], "originalLibrary": identity,
        "rustCommit": COMMIT, "rustVersion": VERSION,
        "identityBasis": "embedded original library compiler/source identifiers plus official distribution version files",
        "upstreamDistributions": entries, "distributionVersions": versions,
        "standardLibraryLocks": locks,
        "vendoredSourcePackages": [{"directory": name, **package} for name, package in sorted(packages.items())],
        "noticeCandidates": notices,
        "limitations": [
            "The 80 full source notices and 31 vendored package directories are a conservative source inventory.",
            "Other-target and development sources are not automatically part of the linked Windows runtime.",
            "The reference distribution is not installed, executed, copied into Nuvylen or treated as a new trusted component.",
            "The original static archive contains LTO/transformed objects; byte-identical runtime reconstruction is not claimed.",
            "This standard-library lockfile is not rav1e's missing final Cargo.lock.",
            "Per-file license choices and remaining GCC/MinGW/runtime distribution scope still require review.",
        ],
    }
    encoded = json.dumps(result, indent=2) + "\n"
    cache.state.local_path("test-results/ffmpeg-rust-runtime.json").write_text(encoded, "utf-8")
    cache.state.local_path("distribution/ffmpeg/RUST_RUNTIME.json").write_text(encoded, "utf-8")
    print(json.dumps({
        "passed": True, "releaseCleared": False, "rustVersion": VERSION,
        "retainedNotices": len(notices), "vendoredSourcePackages": len(packages),
    }, indent=2))


if __name__ == "__main__":
    verify()
