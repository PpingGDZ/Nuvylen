"""Bind missing registry notices to fixed upstream source, without running it."""
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location(
    "build_cache", ROOT / "scripts/verify-ffmpeg-build-cache.py")
cache = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cache)
SPECS = {
    "anes-0.1.6": ("anes", "anes/", ["LICENSE-APACHE", "LICENSE-MIT"]),
    "difflib-0.4.0": ("difflib", "", ["LICENSE"]),
    "profiling-1.0.16": ("profiling", "profiling/", ["LICENSE-APACHE", "LICENSE-MIT"]),
    "profiling-procmacros-1.0.16": (
        "profiling", "profiling-procmacros/", ["LICENSE-APACHE", "LICENSE-MIT"]),
    "simd_helpers-0.1.0": ("simd_helpers", "", ["LICENSE"]),
    "valuable-0.1.1": ("valuable", "valuable/", ["LICENSE"]),
    "winapi-i686-pc-windows-gnu-0.4.0": (
        "winapi", "i686/", ["LICENSE-APACHE", "LICENSE-MIT"]),
    "winapi-x86_64-pc-windows-gnu-0.4.0": (
        "winapi", "x86_64/", ["LICENSE-APACHE", "LICENSE-MIT"]),
    "wit-bindgen-rt-0.39.0": (
        "wit-bindgen", "crates/guest-rust/rt/",
        ["LICENSE-APACHE", "LICENSE-Apache-2.0_WITH_LLVM-exception", "LICENSE-MIT"]),
}
COMMITS = {
    "anes": "378ac7461ecac29fde9e10df7b08359d1315a9ad",
    "difflib": "f035fb8e656f27119e23eca9d5b996df14f3885e",
    "profiling": "0ba524064aae5b4972e6be3424a2acb316f93ba3",
    "simd_helpers": "ca1a2f84aa386d758e98f8a609d990263932fb85",
    "simd_helpers-license": "82040194cd05affb060bf94d6f19f82a771d07fb",
    "valuable": "9efc29b6e58cef28f6566a47aa7e142a55fead77",
    "winapi": "9497609ef44cc9bcd16cd2411c0ee6ccaf5483aa",
    "wit-bindgen": "f2393e6e98fa5f9236cac580db8a3fc9de6a4b70",
}


def read_archive(data, expected_root=None):
    files, root = {}, None
    with tarfile.open(fileobj=io.BytesIO(data), mode="r|gz") as tar:
        for item in cache.members(tar, max_bytes=256 * 1024**2, max_count=30000):
            parts = cache.checked_path(item.name)
            root = root or parts[0]
            if parts[0] != root or (expected_root and root != expected_root):
                raise ValueError("Archive has an unexpected or mixed root.")
            if item.isdir():
                continue
            if not item.isfile() or len(parts) < 2:
                raise ValueError("Linked or unexpected source archive entry.")
            relative = "/".join(parts[1:])
            files[relative] = cache.small_read(tar, item, 16 * 1024**2)
    if not files:
        raise ValueError("Empty source archive.")
    return files


def compare_package(crate, upstream, prefix):
    matched, packaging = [], []
    for relative, data in crate.items():
        if relative in {"Cargo.toml", ".cargo_vcs_info.json"}:
            packaging.append({"file": relative, "reason": "Cargo packaging metadata"})
            continue
        source = prefix + ("Cargo.toml" if relative == "Cargo.toml.orig" else relative)
        if source not in upstream and relative == "Cargo.lock":
            packaging.append({"file": relative, "sha256": cache.state.sha256(data),
                              "reason": "Packaged lockfile absent upstream; not a source match"})
            continue
        if source not in upstream and relative == "README.md" and "README.md" in upstream:
            source = "README.md"
        if upstream.get(source) != data:
            raise ValueError(f"Published package differs from upstream: {relative}")
        matched.append({"file": relative, "upstreamFile": source, "bytes": len(data),
                        "sha256": cache.state.sha256(data)})
    if not any(m["file"].endswith(".rs") for m in matched):
        raise ValueError("No Rust implementation matched.")
    return matched, packaging


def verify():
    manifest = json.loads((ROOT / "licenses/source-manifest.json").read_bytes())
    pins = manifest["supplementalRustNoticeSources"]
    if set(pins) != set(COMMITS):
        raise ValueError("Unexpected upstream notice source collection.")
    sources = {}
    for name, pin in pins.items():
        if pin["commit"] != COMMITS[name]:
            raise ValueError("Unexpected upstream notice commit.")
        path = cache.state.local_path(".runtime/third-party-sources/" + pin["file"])
        data = path.read_bytes()
        if len(data) != pin["size"] or cache.state.sha256(data) != pin["sha256"]:
            raise ValueError("Upstream notice source hash or size differs.")
        if pin["url"] != pin["repository"].replace(
                "https://github.com/", "https://codeload.github.com/") + "/tar.gz/" + pin["commit"]:
            raise ValueError("Upstream archive URL does not bind the repository and commit.")
        sources[name] = read_archive(data)
    # This subsequent commit adds only a license to the unchanged 0.1.0 tree.
    old, licensed = sources["simd_helpers"], sources["simd_helpers-license"]
    if (set(licensed) - set(old) != {"LICENSE"} or
            any(licensed.get(k) != v for k, v in old.items())):
        raise ValueError("License-addition commit changed the original source tree.")
    report_bytes = (ROOT / "test-results/ffmpeg-build-cache.json").read_bytes()
    previous = json.loads(report_bytes)
    if previous.get("passed") is not True or previous.get("releaseCleared") is not False:
        raise ValueError("Missing valid build-layer evidence.")
    missing = {c["name"] + "-" + c["version"]: c
               for c in previous["rav1e"]["registryCrates"] if not c["noticeCandidates"]}
    if set(missing) != set(SPECS):
        raise ValueError("Missing-notice package inventory changed; review it explicitly.")
    layer_pin = manifest["upstreamBuild"]["dependencyBuildRecord"]["supplementalBlobs"]["rav1eLayer"]
    if layer_pin["sha256"] != cache.PINS["rav1eLayer"][1]:
        raise ValueError("Unexpected original registry layer.")
    layer = cache.state.local_path(".runtime/third-party-sources/" + layer_pin["file"])
    with layer.open("rb") as stream:
        if (layer.stat().st_size != layer_pin["size"] or
                hashlib.file_digest(stream, "sha256").hexdigest() != layer_pin["sha256"]):
            raise ValueError("Original registry layer changed.")
    crates = {}
    with tarfile.open(layer, "r|gz") as tar:
        for item in cache.members(tar):
            key = Path(item.name).name.removesuffix(".crate")
            if key not in missing or item.name != missing[key]["registryArchiveMember"]:
                continue
            data = cache.small_read(tar, item, 16 * 1024**2)
            if len(data) != missing[key]["bytes"] or cache.state.sha256(data) != missing[key]["sha256"]:
                raise ValueError("Original registry archive changed.")
            if key in crates:
                raise ValueError("Duplicate registry archive.")
            crates[key] = read_archive(data, key)
    if set(crates) != set(SPECS):
        raise ValueError("A required registry archive is missing.")
    results = []
    for key, (source_name, prefix, notice_names) in SPECS.items():
        crate, source = crates[key], sources[source_name]
        matched, packaging = compare_package(crate, source, prefix)
        vcs = json.loads(crate[".cargo_vcs_info.json"]) if ".cargo_vcs_info.json" in crate else None
        if vcs and vcs["git"]["sha1"] != pins[source_name]["commit"]:
            raise ValueError("Packaged source commit differs from the fixed source.")
        notice_source = "simd_helpers-license" if source_name == "simd_helpers" else source_name
        notices = []
        for name in notice_names:
            data = sources[notice_source][name]
            data.decode("utf-8")
            if len(data) < 200:
                raise ValueError("Unexpectedly short notice.")
            notices.append({
                **cache.retain("rust-upstream-notices/" + key + "/" + name, data),
                "upstreamFile": name, "sourceCollection": notice_source,
            })
        results.append({
            "package": key, "registryArchiveSha256": missing[key]["sha256"],
            "declaredLicense": missing[key]["declaredLicense"],
            "sourceCollection": source_name, "packagedVcsInfo": vcs,
            "binding": "packaged-vcs-and-file-content" if vcs else "published-file-content",
            "matchedFiles": matched, "packagingMetadata": packaging,
            "noticeCandidates": notices,
            "licenseAdditionOnly": source_name == "simd_helpers",
        })
    report = {
        "schemaVersion": 1, "passed": True, "releaseCleared": False,
        "scope": "nine-registry-packages-without-standalone-notices",
        "buildCacheReportSha256": cache.state.sha256(report_bytes),
        "registryLayerSha256": layer_pin["sha256"], "upstreamSources": pins,
        "packages": results,
        "summary": {"packages": len(results),
                    "matchedFiles": sum(len(r["matchedFiles"]) for r in results),
                    "retainedNotices": sum(len(r["noticeCandidates"]) for r in results)},
        "limitations": [
            "File correspondence and retained notices do not establish selected compile/link scope.",
            "Cargo-generated manifests and package-only lockfiles are explicitly excluded from source matching.",
            "simd_helpers notice comes from a subsequent commit adding only LICENSE to the unchanged tree.",
            "No assertion of complete third-party license clearance or final root lockfile recovery.",
        ],
    }
    (ROOT / "test-results/ffmpeg-rust-notices.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"passed": True, "releaseCleared": False, **report["summary"]}))


if __name__ == "__main__":
    verify()
