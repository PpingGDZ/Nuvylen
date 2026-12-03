"""Compare specially prepared cached sources with fixed upstream archives.

Only archives from the recipe's declared upstream or mirror are downloaded.
No upstream code, hooks or configuration are executed or materialized.
"""
import argparse
import configparser
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import tarfile
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
SOURCES = (
    {
        "stage": "20-libiconv", "name": "gnulib",
        "repository": "https://git.savannah.gnu.org/git/gnulib.git",
        "mirror": "https://github.com/coreutils/gnulib.git",
        "revision": "f9e4c24e9bf3f878a11505a8d06bec965f0fca02",
        "url": "https://codeload.github.com/coreutils/gnulib/tar.gz/f9e4c24e9bf3f878a11505a8d06bec965f0fca02",
        "cachedPrefix": "gnulib", "excludedUpstreamRoots": (),
    },
    {
        "stage": "50-amf", "name": "AMF",
        "repository": "https://github.com/GPUOpen-LibrariesAndSDKs/AMF.git",
        "mirror": None, "revision": "57ee0cfb0e1a08d9041f77435653794c1b012be0",
        "url": "https://api.github.com/repos/GPUOpen-LibrariesAndSDKs/AMF/git/trees/57ee0cfb0e1a08d9041f77435653794c1b012be0?recursive=1",
        "format": "git-tree",
        "cachedPrefix": "", "excludedUpstreamRoots": ("Thirdparty",),
    },
)
BUILD_SUBMODULES = (
    {
        "name": "dlg", "repository": "https://github.com/nyorain/dlg.git",
        "revision": "395ccad2c1e0daae535c4d20bb0a3f2424648e17",
        "stages": ("25-freetype", "50-freetype"),
        "section": "dlg", "path": "subprojects/dlg",
        "requiredFiles": ("include/dlg/dlg.h", "include/dlg/output.h", "src/dlg/dlg.c"),
        "noticeFiles": ("LICENSE",),
        "scope": "FreeType autogen.sh initializes the fixed missing gitlink during build; final build logs remain unavailable.",
    },
    {
        "name": "greatest", "repository": "https://github.com/ultravideo/greatest.git",
        "revision": "60e25ce7658ced49f03b52ac14c553cf6ea33de4",
        "stages": ("50-kvazaar",), "section": "greatest", "path": "greatest",
        "requiredFiles": ("greatest.h", "Makefile"),
        "noticeFiles": ("greatest.h",),
        "scope": "Kvazaar autogen.sh initializes this fixed test dependency before autoreconf. Its tests use check_PROGRAMS; the recipe runs make/install, not make check. This does not prove the original final build state.",
    },
)


def digest_file(file):
    value = hashlib.sha256()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024**2), b""):
            value.update(chunk)
    return value.hexdigest()


def safe_file(base, name):
    if not re.fullmatch(r"[\w.-]+", name):
        raise ValueError("Unexpected archive filename.")
    result = base / name
    if any(p.is_symlink() for p in (result, *result.parents)):
        raise ValueError("Linked source paths are not supported.")
    return result


def download(source, allow_download):
    destination = ROOT / ".runtime/third-party-sources/prepared-upstream"
    destination.mkdir(parents=True, exist_ok=True)
    extension = ".tree.json" if source.get("format") == "git-tree" else ".tar.gz"
    file = safe_file(destination, source["name"].lower() + "-" + source["revision"] + extension)
    receipt = safe_file(destination, file.name + ".json")
    if file.exists():
        recorded = json.loads(receipt.read_text("utf-8"))
        if recorded["url"] != source["url"] or recorded["sha256"] != digest_file(file):
            raise ValueError("Retained upstream archive changed.")
        return file, recorded
    if not allow_download:
        raise ValueError("Upstream archive missing. Pass --download to collect it.")
    request = urllib.request.Request(source["url"], headers={"User-Agent": "Nuvylen-source-review"})
    temporary = safe_file(destination, file.name + ".part")
    size = 0
    value = hashlib.sha256()
    try:
        with urllib.request.urlopen(request, timeout=60) as response, temporary.open("xb") as output:
            if response.status != 200 or response.geturl() != source["url"]:
                raise ValueError("Unexpected upstream archive response.")
            for chunk in iter(lambda: response.read(1024**2), b""):
                size += len(chunk)
                limit = 16 if source.get("format") == "git-tree" else 128
                if size > limit * 1024**2:
                    raise ValueError("Upstream archive exceeds collection limit.")
                output.write(chunk)
                value.update(chunk)
        recorded = {"url": source["url"], "file": file.relative_to(ROOT).as_posix(),
                    "size": size, "sha256": value.hexdigest(),
                    "authentication": "HTTPS response from commit-addressed declared upstream/mirror; no signed attestation."}
        temporary.replace(file)
        receipt.write_text(json.dumps(recorded, indent=2) + "\n", "utf-8")
        return file, recorded
    finally:
        if temporary.exists():
            temporary.unlink()


def inspect(file, *, prefix="", strip_root=False, excluded_roots=()):
    result, metadata = {}, {}
    count = size = 0
    archive_root = None
    with tarfile.open(file, "r|gz" if strip_root else "r|xz") as tar:
        for item in tar:
            count += 1
            size += item.size
            if count > 300000 or size > 2 * 1024**3 or item.size > 128 * 1024**2:
                raise ValueError("Source archive exceeds inspection limit.")
            parts = PurePosixPath(item.name).parts
            if item.name.startswith("/") or any(p == ".." or "\\" in p for p in parts):
                raise ValueError("Invalid archive member.")
            if strip_root:
                if archive_root is None:
                    archive_root = parts[0]
                if parts[0] != archive_root:
                    raise ValueError("Upstream archive has multiple roots.")
                parts = parts[1:]
            name = "/".join(parts)
            if not strip_root and item.isfile() and name in {".git/HEAD", ".git/config"}:
                if item.size > 65536:
                    raise ValueError("Git metadata too large.")
                metadata[name] = tar.extractfile(item).read().decode("utf-8")
            if ".git" in parts or not parts or parts[0] in excluded_roots:
                continue
            if prefix:
                if parts[0] != prefix:
                    continue
                parts = parts[1:]
                name = "/".join(parts)
            if not name or item.isdir():
                continue
            if name in result:
                raise ValueError("Duplicate source member.")
            if item.isfile():
                data = tar.extractfile(item).read()
                result[name] = {
                    "kind": "file", "sha256": hashlib.sha256(data).hexdigest(),
                    "gitBlobSha1": hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest(),
                    "lfSha256": hashlib.sha256(data.replace(b"\r\n", b"\n")).hexdigest(),
                }
            elif item.issym():
                data = item.linkname.encode()
                result[name] = {"kind": "symlink", "sha256": hashlib.sha256(data).hexdigest(),
                                "gitBlobSha1": hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()}
            else:
                raise ValueError("Unsupported source member.")
    return result, metadata


def inspect_git_tree(file, excluded_roots):
    document = json.loads(file.read_text("utf-8"))
    if document.get("truncated") is not False or not re.fullmatch(r"[a-f0-9]{40}", document.get("sha", "")):
        raise ValueError("Incomplete upstream Git tree.")
    result = {}
    for item in document["tree"]:
        name = item["path"]
        parts = PurePosixPath(name).parts
        if not parts or name.startswith("/") or "\\" in name or any(p in {".", ".."} for p in parts):
            raise ValueError("Invalid upstream tree path.")
        if parts[0] in excluded_roots or item["type"] == "tree":
            continue
        if (item["type"] != "blob" or item["mode"] not in {"100644", "100755", "120000"} or
                not re.fullmatch(r"[a-f0-9]{40}", item["sha"]) or name in result):
            raise ValueError("Unsupported or duplicate upstream tree entry.")
        result[name] = {"kind": "symlink" if item["mode"] == "120000" else "file",
                        "gitBlobSha1": item["sha"]}
    if not result:
        raise ValueError("Empty upstream Git tree.")
    return result


def collect_build_submodule(cache, allow_download, declaration):
    """Retain source named by a verified fixed gitlink, not a guessed version."""
    revision, repository = declaration["revision"], declaration["repository"]
    parent_evidence = json.loads((ROOT / "test-results/ffmpeg-cached-git.json").read_text("utf-8"))
    parents = []
    for stage in declaration["stages"]:
        project = next(p for p in parent_evidence["projects"] if p["stage"] == stage)
        root = next(r for r in project["roots"] if r["root"] == ".")
        if (not parent_evidence["passed"] or parent_evidence["artifactSha256"] != cache["artifactSha256"] or
                root["changedTrackedFiles"] or root["missingTrackedFiles"] or
                not any(link == {"path": declaration["path"], "commit": revision} for link in root["gitlinks"])):
            raise ValueError("Build submodule gitlink evidence changed.")
        cached = next(a for a in cache["archives"] if a["name"].startswith(stage + "_"))
        cached_file = (ROOT / cached["file"]).resolve()
        if (not cached_file.is_relative_to(ROOT / ".runtime/third-party-sources") or
                digest_file(cached_file) != cached["sha256"]):
            raise ValueError("Build submodule parent source changed.")
        found = False
        with tarfile.open(cached_file, "r|xz") as tar:
            for member in tar:
                if "/".join(PurePosixPath(member.name).parts) != ".gitmodules":
                    continue
                if not member.isfile() or member.size > 65536 or found:
                    raise ValueError("Invalid build submodule metadata.")
                config = configparser.RawConfigParser()
                config.read_string(tar.extractfile(member).read().decode("utf-8"))
                section = 'submodule "' + declaration["section"] + '"'
                if (config.get(section, "path") != declaration["path"] or
                        config.get(section, "url") != repository):
                    raise ValueError("Build submodule source changed.")
                found = True
        if not found:
            raise ValueError("Build submodule declaration missing.")
        parents.append({"stage": stage, "archiveSha256": cached["sha256"], "parentCommit": root["commit"]})
    upstream = repository.removeprefix("https://github.com/").removesuffix(".git")
    source = {"name": declaration["name"], "revision": revision,
              "url": f"https://codeload.github.com/{upstream}/tar.gz/{revision}"}
    file, receipt = download(source, allow_download)
    files, _ = inspect(file, strip_root=True)
    if not all(name in files for name in declaration["requiredFiles"]):
        raise ValueError("Expected build submodule sources missing.")
    notices = []
    with tarfile.open(file, "r|gz") as tar:
        for member in tar:
            name = "/".join(PurePosixPath(member.name).parts[1:])
            if name not in declaration["noticeFiles"]:
                continue
            if not member.isfile() or member.size > 65536:
                raise ValueError("Invalid build submodule license candidate.")
            data = tar.extractfile(member).read()
            if hashlib.sha256(data).hexdigest() != files[name]["sha256"]:
                raise ValueError("Build submodule notice checksum changed.")
            notices.append({"sourcePath": name, "text": data.decode("utf-8"),
                            "sha256": files[name]["sha256"], "bytes": len(data),
                            "scope": "complete-source-file-with-leading-notice" if name.endswith(".h")
                                     else "complete-notice-file"})
    if {notice["sourcePath"] for notice in notices} != set(declaration["noticeFiles"]):
        raise ValueError("Expected build submodule notice missing.")
    return {"name": declaration["name"], "repository": repository, "revision": revision,
            "parents": parents, "sourceArchive": {k: v for k, v in receipt.items() if k != "file"},
            "retainedArchive": file.name, "fileCount": len(files), "noticeCandidates": notices,
            "sourceCollected": True, "actualBuildUseVerified": False,
            "scope": declaration["scope"]}


def verify(allow_download):
    cache = json.loads((ROOT / "test-results/ffmpeg-source-cache.json").read_text("utf-8"))
    manifest = json.loads((ROOT / "licenses/source-manifest.json").read_text("utf-8"))
    if not cache["passed"] or cache["artifactSha256"] != manifest["upstreamBuild"]["sourceCache"]["sha256"]:
        raise ValueError("Verified source cache required.")
    projects = []
    for source in SOURCES:
        upstream_file, provenance = download(source, allow_download)
        cached = next(a for a in cache["archives"] if a["name"].startswith(source["stage"] + "_"))
        file = (ROOT / cached["file"]).resolve()
        if not file.is_relative_to(ROOT / ".runtime/third-party-sources") or digest_file(file) != cached["sha256"]:
            raise ValueError("Cached source archive changed.")
        tree_comparison = source.get("format") == "git-tree"
        if tree_comparison:
            expected = inspect_git_tree(upstream_file, source["excludedUpstreamRoots"])
        else:
            expected, _ = inspect(upstream_file, strip_root=True,
                                  excluded_roots=source["excludedUpstreamRoots"])
        actual, metadata = inspect(file, prefix=source["cachedPrefix"])
        matched, crlf, changed = 0, [], []
        for name in sorted(expected.keys() & actual.keys()):
            old, new = expected[name], actual[name]
            key = "gitBlobSha1" if tree_comparison else "sha256"
            if old["kind"] == new["kind"] and old[key] == new[key]:
                matched += 1
            elif not tree_comparison and old["kind"] == new["kind"] == "file" and old["lfSha256"] == new["lfSha256"]:
                crlf.append(name)
            else:
                changed.append(name)
        missing = sorted(expected.keys() - actual.keys())
        extra = sorted(actual.keys() - expected.keys())
        projects.append({
            "stage": source["stage"], "name": source["name"],
            "repository": source["repository"], "declaredMirror": source["mirror"],
            "revision": source["revision"], "archiveSha256": cached["sha256"],
            "upstreamArchive": {key: value for key, value in provenance.items() if key != "file"},
            "retainedUpstreamArchive": upstream_file.name,
            "comparison": "upstream-Git-blob-SHA1" if tree_comparison else "upstream-archive-SHA256",
            "cachedPrefix": source["cachedPrefix"],
            "recipeRemovedUpstreamRoots": list(source["excludedUpstreamRoots"]),
            "matchedFiles": matched, "crlfOnlyFiles": crlf,
            "changedFiles": changed, "missingFiles": missing, "extraFiles": extra,
            "passed": not changed and not missing and not extra,
        })
        if source["stage"] == "20-libiconv":
            config = configparser.RawConfigParser()
            config.read_string(metadata.get(".git/config", ""))
            head = metadata.get(".git/HEAD", "").strip()
            origin = config.get('remote "origin"', "url", fallback=None)
            git_evidence = json.loads((ROOT / "test-results/ffmpeg-cached-git.json").read_text("utf-8"))
            root = next(root for project in git_evidence["projects"] if project["stage"] == "20-libiconv"
                        for root in project.get("roots", []) if root["root"] == ".")
            projects.append({
                "stage": "20-libiconv", "name": "libiconv",
                "repository": "https://git.savannah.gnu.org/git/libiconv.git",
                "declaredMirror": "git://git.git.savannah.gnu.org/libiconv.git",
                "revision": "baaba39736e3b498e1597bf0e5e899b1f753fb01",
                "archiveSha256": cached["sha256"], "cachedHead": head, "cachedOrigin": origin,
                "workingTreeEvidence": root,
                "passed": git_evidence["passed"] and
                          root["commit"] == head == "baaba39736e3b498e1597bf0e5e899b1f753fb01" and
                          origin == "git://git.git.savannah.gnu.org/libiconv.git" and
                          not root["changedTrackedFiles"] and not root["missingTrackedFiles"],
            })
    result = {
        "completed": True, "passed": all(p["passed"] for p in projects), "releaseCleared": False,
        "artifactSha256": cache["artifactSha256"], "projects": projects,
        "supplementalSourceCollections": [
            collect_build_submodule(cache, allow_download, declaration) for declaration in BUILD_SUBMODULES],
        "limitations": [
            "Commit-addressed HTTPS archives are correspondence observations, not signed build attestations.",
            "Only recipe-declared removals are excluded; remaining generated or extra files stay visible.",
            "Source equality does not determine license choices or prove the final binary was built from the cache.",
        ],
    }
    (ROOT / "test-results/ffmpeg-prepared-correspondence.json").write_text(
        json.dumps(result, indent=2) + "\n", "utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--download", action="store_true", help="Collect missing fixed upstream archives.")
    verify(parser.parse_args().download)
