"""Verify the complete local FFmpeg source delivery, without extracting it.

Usage: python verify-ffmpeg-delivery.py /path/to/source-assets
This standalone checker uses only Python's standard library. It does not
execute build scripts, access the network, or change application files.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import zipfile


def safe_name(name):
    if (not isinstance(name, str) or not name or name.startswith("/") or
            "\\" in name or any(p in {"", ".", ".."} or ":" in p for p in name.split("/"))):
        raise ValueError("Unsafe source delivery path.")
    return name


def check_archive(path, asset):
    if path.is_symlink() or not path.is_file() or path.stat().st_size != asset["bytes"]:
        raise ValueError("Missing, linked or changed source asset.")
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != asset["sha256"]:
            raise ValueError("Source asset digest differs.")
    expected, seen = {}, set()
    for record in asset["members"]:
        name = safe_name(record["file"])
        if name.casefold() in seen:
            raise ValueError("Duplicate or ambiguous source member.")
        seen.add(name.casefold())
        if not isinstance(record["bytes"], int) or record["bytes"] < 0:
            raise ValueError("Invalid source member length.")
        if not re.fullmatch("[a-f0-9]{64}", record["sha256"]):
            raise ValueError("Invalid source member digest.")
        expected[name] = record
    with zipfile.ZipFile(path) as archive:
        if sorted(archive.namelist()) != sorted(expected):
            raise ValueError("ZIP members differ from the manifest.")
        for item in archive.infolist():
            record = expected[item.filename]
            mode = item.external_attr >> 16
            if (mode & 0o170000) not in {0, 0o100000} or item.flag_bits & 1:
                raise ValueError("Linked, special or encrypted ZIP entry.")
            if item.file_size != record["bytes"]:
                raise ValueError("Source member size differs.")
            with archive.open(item) as stream:
                if hashlib.file_digest(stream, "sha256").hexdigest() != record["sha256"]:
                    raise ValueError("Source member digest differs.")
    return len(expected)


def verify(folder):
    if folder.is_symlink():
        raise ValueError("Linked source-delivery directory.")
    manifest_path = folder / "SOURCE_DELIVERY.json"
    if manifest_path.is_symlink():
        raise ValueError("Linked delivery manifest.")
    delivery = json.loads(manifest_path.read_text("utf-8"))
    if (delivery["schemaVersion"] != 1 or delivery["passed"] is not True or
            delivery["releaseCleared"] is not False or
            delivery["selectedStages"] != 89 or
            delivery["selectedSourceArchives"] != 84 or
            delivery["rav1eRegistryArchives"] != 275 or
            delivery["rustPackageReviews"] != 658 or
            delivery["upstreamRunId"] != 44902425207):
        raise ValueError("Unexpected source-delivery scope.")
    seen, source_members, count, metadata_count = set(), [], 0, 0
    for asset in delivery["assets"]:
        name = safe_name(asset["file"])
        if "/" in name or name.casefold() in seen:
            raise ValueError("Duplicate or nested source asset.")
        seen.add(name.casefold())
        count += check_archive(folder / name, asset)
        if asset["kind"] == "source-archives":
            source_members.extend(asset["members"])
        elif asset["kind"] == "evidence-and-notices":
            metadata_count += 1
            required = {"verify-ffmpeg-delivery.py", "SOURCE_ACCESS.md", "REBUILD.md",
                        "evidence/LICENSE_REVIEW.json",
                        "binary-notices/THIRD_PARTY_NOTICES.txt",
                        "binary-notices/NOTICE_INDEX.json",
                        "binary-notices/LICENSE_SELECTIONS.json",
                        "binary-notices/SOURCE_ACCESS.md"}
            if not required.issubset({r["file"] for r in asset["members"]}):
                raise ValueError("Required notices or rebuilding instructions are missing.")
        else:
            raise ValueError("Unreviewed source asset type.")
    if metadata_count != 1:
        raise ValueError("Expected exactly one evidence-and-notices asset.")
    if (sorted(source_members, key=lambda r: r["file"]) != delivery["sourceInventory"] or
            len(source_members) != delivery["sourceArchiveCount"] or
            sum(r["bytes"] for r in source_members) != delivery["sourceArchiveBytes"]):
        raise ValueError("Source assets do not cover the complete input inventory.")
    names = [r["file"] for r in source_members]
    if (len(names) != len(set(n.casefold() for n in names)) or
            sum(n.startswith("source-cache/") for n in names) != 84 or
            sum(n.startswith("rav1e-registry/") for n in names) != 275):
        raise ValueError("Source coverage or uniqueness check failed.")
    expected_sums = "".join(f"{a['sha256']}  {a['file']}\n" for a in delivery["assets"])
    sums_path = folder / "SHA256SUMS.txt"
    if sums_path.is_symlink() or sums_path.read_text("utf-8") != expected_sums:
        raise ValueError("Source-asset checksum list differs.")
    return {"passed": True, "releaseCleared": False,
            "scope": "source-assets-full-readback", "assets": len(seen),
            "checkedZipMembers": count,
            "sourceArchives": len(source_members),
            "sourceBytes": delivery["sourceArchiveBytes"],
            "manifestSha256": hashlib.sha256(manifest_path.read_bytes()).hexdigest(),
            "uploaded": delivery["uploaded"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", nargs="?", type=Path,
                        default=Path(__file__).resolve().parent.parent /
                        "release/ffmpeg-source-44902425207")
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    result = verify(args.folder)
    if args.report:
        args.report.write_text(json.dumps(result, indent=2) + "\n", "utf-8")
    print(json.dumps(result, indent=2))
