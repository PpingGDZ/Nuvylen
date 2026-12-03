"""Verify vendored Rust source against Cargo lock/checksum evidence.

No Cargo commands or downloaded code are executed. The cache is streamed;
only small manifests and hash inventories are retained in memory.
"""
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import tarfile
import tomllib

ROOT = Path(__file__).resolve().parent.parent


def file_digest(file):
    value = hashlib.sha256()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024**2), b""):
            value.update(chunk)
    return value.hexdigest()


def verify():
    cache = json.loads((ROOT / "test-results/ffmpeg-source-cache.json").read_text("utf-8"))
    manifest = json.loads((ROOT / "licenses/source-manifest.json").read_text("utf-8"))
    if not cache["passed"] or cache["artifactSha256"] != manifest["upstreamBuild"]["sourceCache"]["sha256"]:
        raise ValueError("A verified source cache is required.")
    results = []
    for stage in ["50-rav1e", "99-librsvg"]:
        archive = next(a for a in cache["archives"] if a["name"].startswith(stage + "_"))
        source = ROOT / archive["file"]
        if file_digest(source) != archive["sha256"]:
            raise ValueError("Rust source archive changed.")
        roots, lock, config = {}, None, None
        with tarfile.open(source, "r|xz") as tar:
            for item in tar:
                parts = PurePosixPath(item.name).parts
                if item.name.startswith("/") or ".." in parts:
                    raise ValueError("Invalid source path.")
                if not item.isfile() or ".git" in parts:
                    continue
                name = "/".join(parts)
                if name in {"Cargo.lock", ".cargo/config.toml"}:
                    if item.size > 2 * 1024**2:
                        raise ValueError("Cargo metadata too large.")
                    data = tar.extractfile(item).read()
                    if name == "Cargo.lock":
                        lock = tomllib.loads(data.decode())
                    else:
                        config = tomllib.loads(data.decode())
                elif len(parts) >= 3 and parts[0] == "vendor":
                    crate = roots.setdefault(parts[1], {"files": {}})
                    member = "/".join(parts[2:])
                    stream = tar.extractfile(item)
                    value = hashlib.sha256()
                    data = bytearray() if member in {".cargo-checksum.json", "Cargo.toml"} else None
                    for chunk in iter(lambda: stream.read(1024**2), b""):
                        value.update(chunk)
                        if data is not None:
                            data.extend(chunk)
                            if len(data) > 2 * 1024**2:
                                raise ValueError("Vendor metadata too large.")
                    crate["files"][member] = value.hexdigest()
                    if member == ".cargo-checksum.json":
                        crate["checksum"] = json.loads(data)
                    elif member == "Cargo.toml":
                        crate["manifest"] = tomllib.loads(data.decode())
        if not lock:
            raise ValueError("No Cargo lockfile in source cache.")
        registry = [p for p in lock["package"] if p.get("source", "").startswith("registry+")]
        crates = []
        for directory, crate in roots.items():
            package = crate.get("manifest", {}).get("package", {})
            checksum = crate.get("checksum")
            if not checksum or not package.get("name") or not package.get("version"):
                raise ValueError("Vendor crate metadata missing.")
            for name, expected in checksum["files"].items():
                if not re.fullmatch(r"[a-f0-9]{64}", expected) or crate["files"].get(name) != expected:
                    raise ValueError(f"Vendor source checksum mismatch: {directory}/{name}")
            matched_lock = [p for p in registry if p["name"] == package["name"]
                            and p["version"] == package["version"]
                            and p.get("checksum") == checksum.get("package")]
            if not matched_lock:
                raise ValueError("Vendor package is not pinned by the collected lockfile.")
            crates.append({"directory": directory, "name": package["name"],
                           "version": package["version"], "declaredLicense": package.get("license"),
                           "declaredLicenseFile": package.get("license-file"),
                           "registryChecksum": checksum["package"],
                           "verifiedFiles": len(checksum["files"])})
        present = {(p["name"], p["version"], p["registryChecksum"]) for p in crates}
        missing = [{"name": p["name"], "version": p["version"], "checksum": p.get("checksum")}
                   for p in registry if (p["name"], p["version"], p.get("checksum")) not in present]
        results.append({"stage": stage, "archiveSha256": archive["sha256"],
                        "cargoSourceConfiguration": config, "vendorCrates": crates,
                        "registryPackagesWithoutVendoredSource": missing,
                        "nonRegistryPackages": [
                            {"name": p["name"], "version": p["version"], "source": p.get("source")}
                            for p in lock["package"] if not p.get("source", "").startswith("registry+")],
                        "clearance": "pending"})
    report = {"passed": True, "releaseCleared": False, "artifactSha256": cache["artifactSha256"],
              "projects": results,
              "limitations": [
                  "Vendored package equality does not determine the enabled dependency feature/target graph or license compatibility.",
                  "No registry crate is downloaded by this script; missing source remains missing.",
                  "rav1e's build recipe runs cargo update cc, so its cached lockfile alone is not the final build lock.",
              ]}
    (ROOT / "test-results/ffmpeg-rust-vendor.json").write_text(json.dumps(report, indent=2) + "\n", "utf-8")
    print(json.dumps({"passed": True, "releaseCleared": False, "projects": [
        {"stage": p["stage"], "verifiedVendorCrates": len(p["vendorCrates"]),
         "registryPackagesWithoutVendor": len(p["registryPackagesWithoutVendoredSource"])}
        for p in results]}, indent=2))


if __name__ == "__main__":
    verify()
