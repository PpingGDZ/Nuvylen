"""Collect source-license evidence, without executing upstream build scripts.

Run inspect-source-cache.py first. The output is an inventory for review, not
an assertion that every cached project is linked or cleared for distribution.
"""
import hashlib
import json
import configparser
from pathlib import Path, PurePosixPath
import re
import subprocess
import tarfile

ROOT = Path(__file__).resolve().parent.parent


def file_digest(file):
    sha = hashlib.sha256()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            sha.update(chunk)
    return sha.hexdigest()


def review():
    manifest = json.loads((ROOT / "licenses/source-manifest.json").read_text("utf-8"))
    upstream = manifest["upstreamBuild"]
    cache = json.loads((ROOT / "test-results/ffmpeg-source-cache.json").read_text("utf-8"))
    if not cache["passed"] or cache["artifactSha256"] != upstream["sourceCache"]["sha256"]:
        raise ValueError("Source cache has not been verified.")
    catalog = json.loads((ROOT / "electron/component-catalog.json").read_text("utf-8"))
    ffmpeg = ROOT / "resources/engines/ffmpeg.exe"
    digest = file_digest(ffmpeg)
    if digest != next(x["sha256"] for x in catalog["files"] if x["name"] == "ffmpeg.exe"):
        raise ValueError("FFmpeg binary differs from the trusted component.")
    result = subprocess.run([str(ffmpeg), "-hide_banner", "-buildconf"],
                            capture_output=True, check=True)
    buildconf = (result.stdout + result.stderr).decode("utf-8", errors="replace")
    enabled = set(re.findall(r"--enable-([\w-]+)", buildconf))
    forbidden = enabled & {"gpl", "nonfree"}
    if forbidden:
        raise ValueError("Unexpected GPL/nonfree build flags require a new distribution review.")
    recipes = next(x for x in manifest["archives"] if upstream["recipeCommit"] in x["file"])
    recipe_path = ROOT / ".runtime/third-party-sources" / recipes["file"]
    if file_digest(recipe_path) != recipes["sha256"]:
        raise ValueError("Recipe checksum mismatch.")
    scripts = {}
    with tarfile.open(recipe_path, "r:gz") as tar:
        for item in tar:
            if item.isfile() and "/scripts.d/" in item.name and item.name.endswith(".sh"):
                text = tar.extractfile(item).read().decode("utf-8")
                scripts[PurePosixPath(item.name).stem] = text
    destination = ROOT / ".runtime/third-party-sources" / f"cache-{upstream['runId']}" / "review-notices"
    destination.mkdir(parents=True, exist_ok=True)
    for parent in (destination, *destination.parents):
        if parent == ROOT:
            break
        if parent.is_symlink():
            raise ValueError("Notice destination must not contain symlinks.")
    inventory, mapped = [], set()
    for archive in cache["archives"]:
        source = ROOT / archive["file"]
        if source.is_symlink() or file_digest(source) != archive["sha256"]:
            raise ValueError("Cached source has changed.")
        stage = re.sub(r"_[a-f0-9]{64}\.tar\.xz$", "", archive["name"])
        text = scripts.get(stage, "")
        literal = lambda key: (re.search(rf'^{key}="([^"\r\n]*)"', text, re.M) or [None, None])[1]
        configure = re.search(r"^ffbuild_configure\(\)\s*\{(.*?)^\}", text, re.M | re.S)
        flags = sorted(enabled & set(re.findall(r"--enable-([\w-]+)",
                                               configure[1] if configure else "")))
        mapped.update(flags)
        notices, submodules, entries, unpacked, nonportable, notice_bytes = [], [], 0, 0, 0, 0
        git_metadata = {}
        with tarfile.open(source, "r|xz") as tar:
            for item in tar:
                parts = PurePosixPath(item.name).parts
                if item.name.startswith("/") or any(x in {"..", ""} for x in parts):
                    raise ValueError(f"Unsafe nested source path in {stage}.")
                entries += 1
                unpacked += item.size
                if entries > 500000 or unpacked > 12 * 1024**3:
                    raise ValueError("Nested source archive exceeds review limits.")
                # Unix source trees may legitimately contain ':' in fixture
                # filenames. Inventory them, but never materialize these names
                # on Windows where they could select an alternate data stream.
                if any(":" in x or "\\" in x for x in parts):
                    nonportable += 1
                    continue
                if not item.isfile() or not parts or item.size > 2 * 1024**2:
                    continue
                name = parts[-1]
                if ".git" in parts and name in {"HEAD", "config"} and item.size <= 65536:
                    git_at = parts.index(".git")
                    if name == "HEAD" or parts[git_at:] == (".git", "config"):
                        metadata = git_metadata.setdefault("/".join(parts[:git_at]) or ".", {})
                        content = tar.extractfile(item).read().decode("utf-8", errors="replace")
                        if name == "HEAD" and re.fullmatch(r"[a-f0-9]{40}\s*", content):
                            if parts[git_at:] == (".git", "HEAD"):
                                metadata["head"] = content.strip()
                            elif "modules" in parts:
                                metadata.setdefault("submoduleHeads", {})[
                                    "/".join(parts[git_at + 2:-1])] = content.strip()
                        elif name == "config":
                            config = configparser.RawConfigParser(strict=False)
                            config.read_string(content)
                            origin = config.get('remote "origin"', "url", fallback=None)
                            if origin and re.fullmatch(r"https://[^@\s?#]+", origin):
                                metadata["origin"] = origin
                if name == ".gitmodules":
                    submodules.append({"path": item.name,
                        "text": tar.extractfile(item).read().decode("utf-8", errors="replace")})
                notice_name = re.match(
                    r"^(COPYING|COPYRIGHT|LICEN[CS]E|NOTICE|PATENTS?|OFL|FTL)([.\-_]|v?\d|$)",
                    name, re.I)
                root_authors = len(parts) == 1 and name.upper() in {"AUTHORS", "CONTRIBUTORS"}
                embedded_codec_notice = stage == "50-ffnvcodec" and \
                    name in {"nvEncodeAPI.h", "cuviddec.h", "dynlink_cuda.h", "dynlink_cuviddec.h"}
                if not embedded_codec_notice and (len(parts) > 3 or not (notice_name or root_authors)):
                    continue
                data = tar.extractfile(item).read()
                if embedded_codec_notice:
                    comment = re.match(rb"\s*(/\*.*?\*/)", data, re.S)
                    if not comment or b"opyright" not in comment[1] or b"icense" not in comment[1]:
                        continue
                    data = comment[1] + b"\n"
                notice_bytes += len(data)
                if len(notices) >= 4000 or notice_bytes > 32 * 1024**2:
                    raise ValueError("Excessive license candidates in one source archive.")
                target = destination / stage / Path(*parts)
                target.parent.mkdir(parents=True, exist_ok=True)
                if target.is_symlink() or any(p.is_symlink() for p in target.parents if p != ROOT and ROOT in p.parents):
                    raise ValueError("Refusing linked notice output.")
                target.write_bytes(data)
                notices.append({"sourcePath": item.name, "bytes": len(data),
                    "scope": "leading-header-license-comment" if embedded_codec_notice else "complete-notice-file",
                    "sha256": hashlib.sha256(data).hexdigest(),
                    "file": target.relative_to(ROOT).as_posix()})
        expected_revision = literal("SCRIPT_COMMIT")
        recorded_head = git_metadata.get(".", {}).get("head")
        if expected_revision and re.fullmatch(r"[a-f0-9]{40}", expected_revision):
            revision_check = "head-metadata-matches" if recorded_head == expected_revision else "head-metadata-missing-or-different"
        else:
            revision_check = "tag-custom-or-non-git-source-needs-review"
        inventory.append({"stage": stage, "archiveSha256": archive["sha256"],
            "repository": literal("SCRIPT_REPO"), "recipeRevision": literal("SCRIPT_COMMIT"),
            "gitMetadata": git_metadata, "revisionMetadataCheck": revision_check,
            "matchingEnabledFlags": flags,
            "selection": "direct-configure-match" if flags else "dependency-or-unused-cache",
            "licenseCandidates": notices, "submoduleDeclarations": submodules,
            "entries": entries, "unpackedBytes": unpacked, "nonPortableMembersNotExtracted": nonportable,
            "reviewStatus": "evidence-collected-not-cleared"})
        print(f"Reviewed cache {len(inventory)}/{len(cache['archives'])}: {stage}", flush=True)
    report = {
        "passed": True, "scope": "Source and license evidence inventory; release clearance is incomplete.",
        "artifactSha256": cache["artifactSha256"], "ffmpegSha256": digest,
        "buildConfiguration": buildconf, "enabledFlags": sorted(enabled),
        "unmappedEnabledFlags": sorted(enabled - mapped),
        "projects": inventory, "executedUpstreamCode": False,
        "limitations": [
            "Configure matches are not a complete transitive linked-library inventory.",
            "License candidate collection does not determine obligations or compatibility.",
            "Git submodule declarations and vendored Rust/Cargo sources require additional review.",
            "Recipe revisions are recorded; each cached tree still needs revision correspondence checks.",
            "A matching cached Git HEAD is metadata evidence, not proof that every working-tree file is unchanged.",
            "Original build-image digests and complete toolchain provenance are not established.",
        ],
    }
    (ROOT / "test-results/ffmpeg-source-review.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"passed": True, "projects": len(inventory),
        "directConfigureMatches": sum(bool(p["matchingEnabledFlags"]) for p in inventory),
        "licenseCandidates": sum(len(p["licenseCandidates"]) for p in inventory),
        "releaseCleared": False}), flush=True)


if __name__ == "__main__":
    review()
