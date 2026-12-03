"""Inspect selected, hash-pinned OCI layers as data; never extract or run them.

The dependency record directly maps the rav1e execution to its layer chain.
Registry presence is evidence of retained source, not a final link/feature graph.
Only selected notices and package metadata enter the source preview.
"""
import hashlib
import importlib.util
import io
import json
from pathlib import Path, PurePosixPath
import re
import tarfile
import tomllib

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location(
    "build_state", ROOT / "scripts/verify-ffmpeg-build-state.py")
state = importlib.util.module_from_spec(spec)
spec.loader.exec_module(state)
PINS = {
    "imageConfig": (17481, "b5b60a3f458b3208e0f150f51beac5cfd11bf800b79cea9f876423f69b2ab313"),
    "cacheConfig": (134348, "0354384db71161f199bc31e2995b2840ea677018ca07f70de6dddc1608b7ae34"),
    "rav1eLayer": (99108059, "fa3f9f83a9a490d02ff30b96d3f991448c10fcb0fa6bdae77f7de53028c63c9a"),
    "installedLibrariesLayer": (91415488, "861cda89db025f5e37caaa2edcf73192b6d0e39e4de2779c277a2dd669cb8ec2"),
}
REGISTRY_CHECKS = {
    "cc-1.11.2": (150699, "33ef9e3e8154a45c7a95cff4c1299702106ad94062d7bb85fdc5d3a5afd91d45"),
    "find-msvc-tools-0.1.15": (31634, "1c66915cc5391097de7a2b0b972e8505aa33c0df401fd3a6811dbdb32881ba48"),
    "shlex-2.0.1": (19332, "f8fadd59c855ef2080decdef8ff161eb6661b86933c9d82e5ba29dc602a55aba"),
}
REGISTRY = "index.crates.io-1949cf8c6b5b557f"
NOTICE = re.compile(r"^(?:licen[cs]e|copying|copyright|notice|authors)(?:[._-].*)?$", re.I)


def digest_stream(stream):
    value = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024**2), b""):
        value.update(chunk)
    return value.hexdigest()


def checked_path(name):
    parts = PurePosixPath(name).parts
    if (not parts or name.startswith("/") or "\\" in name or
            any(p in {".", ".."} or ":" in p for p in parts)):
        raise ValueError("Invalid archive path.")
    return parts


def members(tar, max_bytes=1024**3, max_count=100000):
    total = 0
    seen = set()
    for count, item in enumerate(tar, 1):
        if item.isdir() and item.name in {".", "./"}:
            continue
        normalized = "/".join(checked_path(item.name))
        total += item.size
        if (count > max_count or total > max_bytes or item.size > 128 * 1024**2 or
                normalized in seen or item.size < 0):
            raise ValueError("Oversized or duplicate archive entry.")
        seen.add(normalized)
        yield item


def small_read(tar, item, limit=2 * 1024**2):
    if not item.isfile() or item.size > limit:
        raise ValueError("Unexpected metadata member type or size.")
    data = tar.extractfile(item).read(limit + 1)
    if len(data) != item.size:
        raise ValueError("Truncated member.")
    return data


def retain(relative, data):
    path = state.local_path("distribution/ffmpeg/" + relative)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return {"file": relative, "bytes": len(data), "sha256": state.sha256(data)}


def load_inputs():
    manifest = json.loads(state.local_path("licenses/source-manifest.json").read_bytes())
    upstream = manifest["upstreamBuild"]
    pinned = upstream["dependencyBuildRecord"]
    record = state.read_record(state.local_path(".runtime/third-party-sources/" + pinned["file"]))
    index = json.loads(record["index.json"])
    layout = json.loads(state.referenced(record, index["manifests"][0]))
    history = json.loads(state.referenced(record, layout["config"]))
    provenance, = history["Result"]["Attestations"]
    provenance = json.loads(state.referenced(record, provenance))
    result = json.loads(state.referenced(record, history["Result"]["ResultDeprecated"]))
    if (history["Ref"] != state.BUILD_REF or upstream["recipeCommit"] != state.RECIPE or
            upstream["runId"] != 44902425207):
        raise ValueError("Unexpected build identity.")
    paths = {}
    for key, (size, sha) in PINS.items():
        entry = pinned["supplementalBlobs"][key]
        path = state.local_path(".runtime/third-party-sources/" + entry["file"])
        with path.open("rb") as stream:
            actual = digest_stream(stream)
        if (entry["size"] != size or entry["sha256"] != sha or
                path.stat().st_size != size or actual != sha):
            raise ValueError("Supplemental blob differs from the reviewed input.")
        paths[key] = path
    if result["config"]["digest"] != "sha256:" + PINS["imageConfig"][1]:
        raise ValueError("Image config is not referenced by the recorded result.")
    installed, = [d for d in result["layers"]
                  if d["digest"] == "sha256:" + PINS["installedLibrariesLayer"][1]]
    if installed["size"] != PINS["installedLibrariesLayer"][0]:
        raise ValueError("Installed-library descriptor size differs.")
    cache_sha = PINS["cacheConfig"][1]
    status = record["blobs/sha256/1fbb73ef5bcea79d6ce2d17c785dc73c283937040efb2d4e55fc32dcc5d53f4d"]
    if b"writing config sha256:" + cache_sha.encode() not in status:
        raise ValueError("Cache config digest is absent from the pinned build status.")
    config = json.loads(paths["cacheConfig"].read_bytes())
    if len(config["layers"]) != 281 or len(config["records"]) != 542:
        raise ValueError("Unexpected cache index.")
    # Check every reference and parent chain before using any selected result.
    for i, layer in enumerate(config["layers"]):
        if not re.fullmatch(r"sha256:[a-f0-9]{64}", layer["blob"]):
            raise ValueError("Invalid cache layer digest.")
        seen = set()
        cursor = i
        while cursor != -1:
            if cursor in seen or not 0 <= cursor < len(config["layers"]):
                raise ValueError("Invalid or cyclic cache layer parent.")
            seen.add(cursor)
            cursor = config["layers"][cursor]["parent"]
    for record_entry in config["records"]:
        for dependency in record_entry.get("inputs", []):
            for link in dependency:
                if not 0 <= link["link"] < len(config["records"]):
                    raise ValueError("Invalid cache record link.")
        for res in record_entry.get("layers", []):
            if not 0 <= res["layer"] < len(config["layers"]):
                raise ValueError("Invalid cache result layer.")
    steps = provenance["buildDefinition"]["internalParameters"]["buildConfig"]["llbDefinition"]
    rav1e, = [s for s in steps if
              "STAGENAME=50-rav1e" in s["op"]["Op"].get("exec", {}).get("meta", {}).get("env", [])]
    operation = rav1e["op"]["Op"]["exec"]
    if operation["meta"]["args"] != ["/bin/sh", "-c", "run_stage /stage.sh"]:
        raise ValueError("Unexpected rav1e execution.")
    chains = provenance["runDetails"]["metadata"]["buildkit_metadata"]["layers"][rav1e["id"] + ":0"]
    chain, = chains
    if chain[-1] != {"mediaType": "application/vnd.oci.image.layer.v1.tar+gzip",
                     "digest": "sha256:" + PINS["rav1eLayer"][1],
                     "size": PINS["rav1eLayer"][0]}:
        raise ValueError("rav1e layer is not the recorded execution output.")
    matching = []
    for i, entry in enumerate(config["records"]):
        for res in entry.get("layers", []):
            cursor = res["layer"]
            candidate = []
            while cursor != -1:
                layer = config["layers"][cursor]
                candidate.append(layer["blob"])
                cursor = layer["parent"]
            if candidate[::-1] == [d["digest"] for d in chain]:
                matching.append({"record": i, "digest": entry["digest"],
                                 "createdAt": res["createdAt"]})
    if len(matching) != 1:
        raise ValueError("rav1e layer chain does not have a unique cached result.")
    return paths, upstream, {"execution": rav1e["id"], "layerChain": chain,
                             "matchingCacheResult": matching[0]}


def read_crate(data, filename):
    files, notices, package = {}, [], None
    with tarfile.open(fileobj=io.BytesIO(data), mode="r|gz") as tar:
        for item in members(tar, max_bytes=256 * 1024**2, max_count=20000):
            parts = checked_path(item.name)
            if parts[0] != filename:
                raise ValueError("Crate root differs from the registry filename.")
            if item.isdir():
                continue
            if not item.isfile() or len(parts) < 2:
                raise ValueError("Linked or unexpected crate member.")
            relative = "/".join(parts[1:])
            if relative == "Cargo.toml" or NOTICE.fullmatch(parts[-1]):
                text = small_read(tar, item)
                files[relative] = state.sha256(text)
                if relative == "Cargo.toml":
                    package = tomllib.loads(text.decode("utf-8"))["package"]
                else:
                    notices.append((relative, text))
            else:
                files[relative] = digest_stream(tar.extractfile(item))
    if not package or package["name"] + "-" + package["version"] != filename:
        raise ValueError("Crate package identity differs.")
    # Some packages declare a nonstandard license filename.
    license_file = package.get("license-file")
    if license_file and license_file not in {n for n, _ in notices}:
        checked_path(license_file)
        with tarfile.open(fileobj=io.BytesIO(data), mode="r|gz") as tar:
            for item in members(tar, max_bytes=256 * 1024**2, max_count=20000):
                if item.name == filename + "/" + license_file:
                    notices.append((license_file, small_read(tar, item)))
        if license_file not in {n for n, _ in notices}:
            raise ValueError("Declared license file is absent from crate.")
    return package, files, notices


def registry_sources(path):
    crates, source_files, index_entries = {}, {}, {}
    retained_notices = []
    with tarfile.open(path, "r|gz") as tar:
        for item in members(tar):
            prefix = f"opt/cargo/registry/cache/{REGISTRY}/"
            if not item.isfile() or not item.name.startswith(prefix):
                continue
            filename = item.name.removeprefix(prefix)
            if not re.fullmatch(r"[\w.+-]+\.crate", filename):
                raise ValueError("Invalid registry archive filename.")
            key = filename.removesuffix(".crate")
            data = small_read(tar, item, 16 * 1024**2)
            package, files, notices = read_crate(data, key)
            crates[key] = {"name": package["name"], "version": package["version"],
                           "registryArchiveMember": item.name,
                           "sha256": state.sha256(data), "bytes": len(data),
                           "declaredLicense": package.get("license"),
                           "declaredLicenseFile": package.get("license-file"),
                           "declaredRepository": package.get("repository"),
                           "files": files, "noticeCandidates": []}
            for relative, text in notices:
                notice = retain(f"rav1e-registry-notices/{key}/{relative}", text)
                crates[key]["noticeCandidates"].append(notice)
                retained_notices.append(notice)
    if len(crates) != 275:
        raise ValueError("Unexpected retained registry package count.")
    with tarfile.open(path, "r|gz") as tar:
        for item in members(tar):
            if not item.isfile():
                continue
            src_prefix = f"opt/cargo/registry/src/{REGISTRY}/"
            index_prefix = f"opt/cargo/registry/index/{REGISTRY}/.cache/"
            if item.name.startswith(src_prefix):
                key, separator, relative = item.name.removeprefix(src_prefix).partition("/")
                if key not in crates or not separator:
                    raise ValueError("Registry source without a cached archive.")
                source_files.setdefault(key, {})[relative] = digest_stream(tar.extractfile(item))
            elif item.name.startswith(index_prefix):
                data = small_read(tar, item, 16 * 1024**2)
                # Sparse-index cache records are NUL-delimited JSON versions.
                for block in data.split(b"\0"):
                    if not block.startswith(b'{"name":'):
                        continue
                    entry = json.loads(block)
                    key = entry["name"] + "-" + entry["vers"]
                    if key in crates:
                        if key in index_entries:
                            raise ValueError("Duplicate registry version entry.")
                        index_entries[key] = entry
    for key, crate in crates.items():
        index = index_entries.get(key)
        if not index or index["cksum"] != crate["sha256"]:
            raise ValueError("Registry archive differs from the retained sparse index.")
        actual = source_files.get(key, {})
        for name, expected in crate["files"].items():
            if actual.get(name) != expected:
                raise ValueError("Unpacked registry source differs from its archive.")
        extra = set(actual) - set(crate["files"])
        if extra - {".cargo-ok", ".cargo-checksum.json"}:
            raise ValueError("Unexpected additional unpacked source file.")
        crate["verifiedSourceFiles"] = len(crate["files"])
        crate["sourceTreeSha256"] = state.sha256(json.dumps(
            crate.pop("files"), sort_keys=True, separators=(",", ":")).encode())
        crate["registryDependencyDeclarations"] = index["deps"]
    return crates, retained_notices


def compare_cached_lock(crates, upstream):
    cache = json.loads(state.local_path("test-results/ffmpeg-source-cache.json").read_bytes())
    if not cache["passed"] or cache["artifactSha256"] != upstream["sourceCache"]["sha256"]:
        raise ValueError("Matching verified source inventory required.")
    archive, = [a for a in cache["archives"] if a["name"].startswith("50-rav1e_")]
    path = state.local_path(archive["file"])
    with path.open("rb") as stream:
        if digest_stream(stream) != archive["sha256"]:
            raise ValueError("Cached rav1e source changed.")
    lock = None
    with tarfile.open(path, "r|xz") as tar:
        for item in members(tar):
            if PurePosixPath(item.name).as_posix() == "Cargo.lock":
                lock = tomllib.loads(small_read(tar, item).decode())
    if lock is None:
        raise ValueError("Missing cached lockfile.")
    packages = {p["name"] + "-" + p["version"]: p for p in lock["package"]
                if p.get("source", "").startswith("registry+")}
    shared = set(packages) & set(crates)
    if any(packages[k]["checksum"] != crates[k]["sha256"] for k in shared):
        raise ValueError("Cached lock package checksum differs.")
    independent_checks = []
    for key in sorted(set(crates) - set(packages)):
        size, sha = REGISTRY_CHECKS[key]
        path = state.local_path(
            ".runtime/third-party-sources/build-state-44902425207/registry-check/" + key + ".crate")
        with path.open("rb") as stream:
            actual = digest_stream(stream)
        if path.stat().st_size != size or actual != sha or crates[key]["sha256"] != sha:
            raise ValueError("Independent registry source differs from the build layer.")
        independent_checks.append({
            "name": crates[key]["name"], "version": crates[key]["version"],
            "bytes": size, "sha256": sha,
            "source": f"https://static.crates.io/crates/{crates[key]['name']}/{key}.crate",
        })
    return {"sourceArchiveSha256": archive["sha256"],
            "cachedLockRegistryPackages": len(packages),
            "matchingArchiveChecksums": len(shared),
            "cachedLockPackagesAbsentFromLayer": sorted(set(packages) - set(crates)),
            "layerPackagesAbsentFromCachedLock": sorted(set(crates) - set(packages)),
            "independentRegistryArchiveChecks": independent_checks,
            "finalLockfileRecovered": False}


def installed_metadata(path):
    pkgconfigs, notices, libraries = [], [], []
    with tarfile.open(path, "r|gz") as tar:
        for item in members(tar):
            if not item.isfile():
                continue
            if item.name.startswith(("opt/ffbuild/lib/pkgconfig/", "opt/ffbuild/share/pkgconfig/")) and item.name.endswith(".pc"):
                data = small_read(tar, item)
                text = data.decode("utf-8")
                fields = {}
                for line in text.splitlines():
                    if re.match(r"^(?:Name|Version|Requires(?:\.private)?|Libs(?:\.private)?):", line):
                        key, value = line.split(":", 1)
                        fields.setdefault(key, []).append(value.strip())
                entry = retain("build-state/installed-pkgconfig/" + item.name.removeprefix("opt/ffbuild/"), data)
                pkgconfigs.append({"sourcePath": item.name, **entry, "fields": fields})
            elif item.name.startswith("opt/ffbuild/share/") and NOTICE.fullmatch(PurePosixPath(item.name).name):
                notices.append(retain("build-state/installed-notices/" + item.name.removeprefix("opt/ffbuild/"),
                                      small_read(tar, item)))
            elif item.name.startswith("opt/ffbuild/lib/") and item.name.endswith((".a", ".dll", ".lib")):
                libraries.append({"sourcePath": item.name, "bytes": item.size,
                                  "sha256": digest_stream(tar.extractfile(item))})
    if len(pkgconfigs) != 134:
        raise ValueError("Unexpected installed pkg-config count.")
    return {"pkgconfigFiles": pkgconfigs, "noticeCandidates": notices,
            "installedLibraryFiles": libraries,
            "finalLinkedLibraryInventory": False}


def verify():
    paths, upstream, binding = load_inputs()
    crates, notices = registry_sources(paths["rav1eLayer"])
    report = {
        "schemaVersion": 1, "passed": True, "releaseCleared": False,
        "scope": "selected-original-build-layer-source-and-installed-metadata",
        "runId": upstream["runId"], "recipeCommit": upstream["recipeCommit"],
        "buildRecordSha256": state.RECORD_SHA256,
        "sourceCacheSha256": upstream["sourceCache"]["sha256"],
        "blobs": {k: {"size": s, "sha256": h} for k, (s, h) in PINS.items()},
        "rav1e": {**binding, "registrySourcesRecovered": True,
                  "cachedLockComparison": compare_cached_lock(crates, upstream),
                  "registryCrates": [crates[k] for k in sorted(crates)]},
        "installedLibraries": installed_metadata(paths["installedLibrariesLayer"]),
        "limitations": [
            "Embedded provenance and build-status hashes bind these inputs to the pinned record; no independent signature is asserted.",
            "The sparse registry index is from the same build layer, not an independently signed registry attestation.",
            "Retained registry packages include optional, development and other-target inputs; presence does not establish that they were compiled or linked.",
            "The final rav1e root Cargo.lock was removed with the stage source directory and has not been recovered.",
            "Installed pkg-config files and library hashes are original dependency-image metadata, not a final FFmpeg per-object link map.",
            "The complete build image, compiler/runtime source coverage and selected license alternatives remain under review.",
        ],
    }
    state.local_path("test-results/ffmpeg-build-cache.json").write_text(
        json.dumps(report, indent=2) + "\n", "utf-8")
    print(json.dumps({"passed": True, "releaseCleared": False,
                      "registryCrates": len(crates),
                      "verifiedRegistrySourceFiles": sum(c["verifiedSourceFiles"] for c in crates.values()),
                      "registryNoticeCandidates": len(notices),
                      "installedPkgconfigs": len(report["installedLibraries"]["pkgconfigFiles"]),
                      "cachedLockComparison": report["rav1e"]["cachedLockComparison"]}, indent=2))


if __name__ == "__main__":
    verify()
