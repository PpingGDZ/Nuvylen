"""Verify and inventory the pinned FFmpeg source cache without running its code.

The original ZIP stays where the caller put it. Only regular source archives
are materialized under the ignored workspace; upstream symlinks become report
entries, never filesystem links.
"""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent


def digest(file):
    sha = hashlib.sha256()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            sha.update(chunk)
    return sha.hexdigest()


def inspect(archive):
    manifest = json.loads((ROOT / "licenses/source-manifest.json").read_text("utf-8"))
    upstream = manifest["upstreamBuild"]
    expected = upstream["sourceCache"]
    archive = archive.resolve(strict=True)
    if archive.stat().st_size != expected["size"] or digest(archive) != expected["sha256"]:
        raise ValueError("Source cache does not match the pinned artifact.")
    dest = ROOT / ".runtime/third-party-sources" / f"cache-{upstream['runId']}" / "archives"
    dest.mkdir(parents=True, exist_ok=True)
    for parent in (dest, *dest.parents):
        if parent == ROOT:
            break
        if parent.is_symlink():
            raise ValueError("Source destination must not contain symlinks.")
    inventory, aliases = [], []
    names, extracted = set(), 0
    with zipfile.ZipFile(archive) as zip_file:
        entries = zip_file.infolist()
        if len(entries) != 1 or entries[0].filename != "cache.tar.gz":
            raise ValueError("Unexpected source-cache ZIP layout.")
        if entries[0].file_size > 3 * 1024**3:
            raise ValueError("Nested source cache exceeds the size limit.")
        with zip_file.open(entries[0]) as stream, tarfile.open(fileobj=stream, mode="r|gz") as tar:
            for item in tar:
                parts = PurePosixPath(item.name).parts
                if len(parts) != 3 or parts[:2] != (".cache", "downloads"):
                    raise ValueError(f"Unexpected source-cache member: {item.name}")
                name = parts[-1]
                if name in names or len(names) >= 500:
                    raise ValueError("Duplicate or excessive cache entries.")
                names.add(name)
                if item.issym():
                    if not re.fullmatch(r"[\w.+-]+\.tar\.xz", name) or not re.fullmatch(
                        r"[\w.+-]+_[a-f0-9]{64}\.tar\.xz", item.linkname
                    ):
                        raise ValueError("Unexpected source-cache alias.")
                    aliases.append({"name": name, "target": item.linkname})
                    continue
                if not item.isfile() or not re.fullmatch(r"[\w.+-]+_[a-f0-9]{64}\.tar\.xz", name):
                    raise ValueError("Only regular source archives and safe aliases are supported.")
                extracted += item.size
                if item.size > 1024**3 or extracted > 3 * 1024**3:
                    raise ValueError("Source archives exceed the size limit.")
                target = dest / name
                temporary = dest / (name + ".partial")
                if target.is_symlink() or temporary.is_symlink():
                    raise ValueError("Refusing a linked archive target.")
                sha, count = hashlib.sha256(), 0
                try:
                    with tar.extractfile(item) as source, temporary.open("wb") as output:
                        for chunk in iter(lambda: source.read(1024 * 1024), b""):
                            count += len(chunk)
                            if count > item.size:
                                raise ValueError("Source member exceeds its declared size.")
                            output.write(chunk)
                            sha.update(chunk)
                    if count != item.size:
                        raise ValueError("Incomplete source archive.")
                    if target.exists():
                        if target.stat().st_size != count or digest(target) != sha.hexdigest():
                            raise ValueError("Existing source archive differs; preserving it.")
                        temporary.unlink()
                    else:
                        temporary.replace(target)
                finally:
                    if temporary.exists():
                        temporary.unlink()
                inventory.append({
                    "name": name, "bytes": count, "sha256": sha.hexdigest(),
                    "file": target.relative_to(ROOT).as_posix(),
                })
    files = {item["name"] for item in inventory}
    if any(alias["target"] not in files for alias in aliases):
        raise ValueError("Source alias refers to a missing archive.")
    report = {
        "passed": True,
        "scope": "Pinned source-cache integrity and regular archive inventory; not license clearance.",
        "runId": upstream["runId"], "artifactSha256": expected["sha256"],
        "bytes": expected["size"], "archiveCount": len(inventory),
        "archives": inventory, "aliases": aliases,
        "executedUpstreamCode": False,
        "limitations": [
            "Includes disabled and other-platform dependencies; not an installed-library SBOM.",
            "Transitive licenses, source revisions and build-image provenance need separate review.",
        ],
    }
    report_file = ROOT / "test-results/ffmpeg-source-cache.json"
    report_file.parent.mkdir(exist_ok=True)
    report_file.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "passed": True, "archiveCount": len(inventory), "aliases": len(aliases),
        "archiveBytes": extracted, "report": report_file.relative_to(ROOT).as_posix(),
    }))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    inspect(parser.parse_args().archive)
