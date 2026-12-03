"""Verify initialized submodules retained in the pinned source cache.

Read Git pointers as data only. Copy only bounded object files into isolated
stores; never use cached config, hooks, alternates or fetch missing objects.
"""
import configparser
import hashlib
import importlib.util
import json
import os
from pathlib import Path, PurePosixPath
import posixpath
import re
import shutil
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("cached_git", ROOT / "scripts/verify-cached-git.py")
cached_git = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cached_git)


def inspect_archive(file):
    pointers, metadata, blobs = {}, {}, {}
    with tarfile.open(file, "r|xz") as tar:
        total = count = 0
        for item in tar:
            count += 1
            total += item.size
            parts = PurePosixPath(item.name).parts
            if (item.name.startswith("/") or "\\" in item.name or ".." in parts or
                    any(":" in part for part in parts) or
                    count > 400000 or total > 4 * 1024**3 or item.size > 1024**3):
                raise ValueError("Invalid or oversized cached source.")
            name = "/".join(parts)
            if ".git" in parts:
                if not item.isfile():
                    continue
                if parts[-1] == ".git":
                    if item.size > 16384:
                        raise ValueError("Oversized submodule pointer.")
                    text = tar.extractfile(item).read().decode("utf-8").strip()
                    if not text.startswith("gitdir: "):
                        raise ValueError("Invalid submodule pointer.")
                    root = "/".join(parts[:-1])
                    gitdir = posixpath.normpath(posixpath.join(root, text.removeprefix("gitdir: ")))
                    normalized = PurePosixPath(gitdir).parts
                    if (not gitdir.startswith(".git/modules/") or
                            any(p in {"..", "."} or ":" in p or "\\" in p for p in normalized)):
                        raise ValueError("Submodule pointer leaves cached module stores.")
                    if root in pointers:
                        raise ValueError("Duplicate submodule pointer.")
                    pointers[root] = gitdir
                elif name.startswith(".git/modules/") and parts[-1] in {"HEAD", "config"}:
                    if item.size > 65536:
                        raise ValueError("Oversized submodule metadata.")
                    metadata[name] = tar.extractfile(item).read().decode("utf-8")
                continue
            if name in blobs and (item.isfile() or item.issym()):
                raise ValueError("Duplicate cached source file.")
            if item.isfile():
                stream = tar.extractfile(item)
                if item.size <= 8 * 1024**2:
                    data = stream.read()
                    blobs[name] = {
                        "raw": cached_git.git_hash("blob", data),
                        "lf": cached_git.git_hash("blob", data.replace(b"\r\n", b"\n")),
                    }
                else:
                    digest = hashlib.sha1(b"blob " + str(item.size).encode() + b"\0")
                    for block in iter(lambda: stream.read(1024**2), b""):
                        digest.update(block)
                    blobs[name] = {"raw": digest.hexdigest()}
            elif item.issym():
                blobs[name] = {"raw": cached_git.git_hash("blob", item.linkname.encode("utf-8"))}
    return pointers, metadata, blobs


def verify_project(project, archive, git, environment, declaration):
    file = (ROOT / archive["file"]).resolve()
    if (not file.is_relative_to(ROOT / ".runtime/third-party-sources") or
            cached_git.digest(file) != archive["sha256"]):
        raise ValueError("Cached source archive changed.")
    pointers, metadata, blobs = inspect_archive(file)
    modules = []
    with tempfile.TemporaryDirectory(prefix="Nuvylen-submodule-evidence-", dir=ROOT / ".runtime") as temporary:
        stores = {gitdir: Path(temporary) / str(i) for i, gitdir in enumerate(pointers.values())}
        if len(stores) != len(pointers):
            raise ValueError("Multiple working trees share a module store.")
        for store in stores.values():
            (store / "objects").mkdir(parents=True)
            (store / "refs").mkdir()
            (store / "HEAD").write_text("ref: refs/heads/unused\n", "ascii")
        copied_bytes = 0
        with tarfile.open(file, "r|xz") as tar:
            for item in tar:
                if not item.isfile():
                    continue
                name = "/".join(PurePosixPath(item.name).parts)
                match = re.fullmatch(
                    r"(.+?)/objects/([a-f0-9]{2}/[a-f0-9]{38}|pack/pack-[a-f0-9]{40}\.(?:pack|idx))", name)
                if not match or match[1] not in stores:
                    continue
                copied_bytes += item.size
                if item.size > 1024**3 or copied_bytes > 2 * 1024**3:
                    raise ValueError("Module object data exceeds bounds.")
                target = stores[match[1]] / "objects" / match[2]
                target.parent.mkdir(parents=True, exist_ok=True)
                with target.open("xb") as output:
                    shutil.copyfileobj(tar.extractfile(item), output, 1024**2)
        for root, gitdir in sorted(pointers.items()):
            head = metadata.get(gitdir + "/HEAD", "").strip()
            if not re.fullmatch(r"[a-f0-9]{40}", head):
                raise ValueError("Expected detached module commit.")
            config = configparser.RawConfigParser()
            config.read_string(metadata.get(gitdir + "/config", ""))
            origin = config.get('remote "origin"', "url", fallback=None)
            if origin and not re.fullmatch(r"https://[^@\s?#]+", origin):
                raise ValueError("Unexpected module origin.")
            command = [git, "--no-replace-objects", f"--git-dir={stores[gitdir]}",
                       "-c", "core.hooksPath=disabled", "-c", "core.fsmonitor=false"]

            def run(*args):
                result = subprocess.run(command + list(args), env=environment,
                                        capture_output=True, timeout=30)
                if result.returncode:
                    raise ValueError("Module object unavailable; network fetching is disabled.")
                return result.stdout

            commit = run("cat-file", "commit", head)
            if cached_git.git_hash("commit", commit) != head:
                raise ValueError("Module commit hash mismatch.")
            tree = re.match(rb"tree ([a-f0-9]{40})\n", commit)[1].decode()
            entries = []
            for row in run("ls-tree", "-rz", "--full-tree", head).split(b"\0"):
                if row:
                    attributes, name = row.split(b"\t", 1)
                    mode, kind, object_id = attributes.split(b" ")
                    entries.append((mode, object_id.decode(), name))
            if cached_git.tree_digest(entries) != tree:
                raise ValueError("Module tree does not match commit.")
            changed, missing, crlf, links = [], [], [], []
            matched = 0
            for mode, object_id, name in entries:
                relative = name.decode("utf-8")
                if mode == b"160000":
                    links.append({"path": relative, "commit": object_id})
                    continue
                actual = blobs.get(root + "/" + relative)
                if actual is None:
                    missing.append(relative)
                elif actual["raw"] == object_id:
                    matched += 1
                elif actual.get("lf") == object_id:
                    crlf.append(relative)
                else:
                    changed.append(relative)
            modules.append({
                "root": root, "commit": head, "tree": tree, "origin": origin,
                "matchedBlobs": matched, "crlfOnlyFiles": crlf,
                "changedTrackedFiles": changed, "missingTrackedFiles": missing,
                "gitlinks": links, "passed": not changed and not missing,
            })
    links = []
    for parent in project.get("roots", []) + modules:
        for link in parent["gitlinks"]:
            path = link["path"] if parent["root"] == "." else parent["root"] + "/" + link["path"]
            found = next((root for root in project.get("roots", []) + modules if root["root"] == path), None)
            links.append({
                "parentRoot": parent["root"], "path": path, "declaredCommit": link["commit"],
                "cachedCommit": found["commit"] if found else None,
                "status": "not-initialized-in-cache" if found is None else
                          "matches-parent" if found["commit"] == link["commit"] else "different-from-parent",
            })
            if found and found["commit"] != link["commit"]:
                override = next((source for source in declaration["sourceDeclarations"]
                                 if path in source["matchingCachedGitRoots"] and source["status"] in {
                                     "head-metadata-matches", "upstream-tag-and-head-match"}), None)
                if override:
                    links[-1]["recipeOverride"] = {
                        "repository": override["repository"], "revision": override["revision"],
                        "script": declaration["recipe"]["script"],
                        "scriptSha256": declaration["recipe"]["sha256"],
                        "evidence": override["status"],
                        "scope": "Pinned recipe declares a replacement source at this verified cached root.",
                    }
    return {
        "stage": project["stage"], "archiveSha256": archive["sha256"],
        "modules": modules, "gitlinks": links,
        "passed": all(module["passed"] for module in modules),
    }


def verify():
    cache = json.loads((ROOT / "test-results/ffmpeg-source-cache.json").read_text("utf-8"))
    existing = json.loads((ROOT / "test-results/ffmpeg-cached-git.json").read_text("utf-8"))
    manifest = json.loads((ROOT / "licenses/source-manifest.json").read_text("utf-8"))
    index = json.loads((ROOT / "distribution/ffmpeg/SOURCE_INDEX.json").read_text("utf-8"))
    if (not cache["passed"] or not existing["passed"] or cache["artifactSha256"] !=
            existing["artifactSha256"] or cache["artifactSha256"] !=
            manifest["upstreamBuild"]["sourceCache"]["sha256"]):
        raise ValueError("Matching verified cache and working-tree reports required.")
    if index["upstreamBuild"] != manifest["upstreamBuild"]:
        raise ValueError("Recipe evidence does not match the current source manifest.")
    git = shutil.which("git")
    if not git:
        raise ValueError("Git is required for isolated object reads.")
    environment = {k: v for k, v in os.environ.items() if not k.upper().startswith("GIT_")}
    environment.update(GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull,
                       GIT_TERMINAL_PROMPT="0", GIT_NO_REPLACE_OBJECTS="1",
                       GIT_NO_LAZY_FETCH="1", GIT_OPTIONAL_LOCKS="0")
    projects = []
    for project in existing["projects"]:
        if not any(root["gitlinks"] for root in project.get("roots", [])):
            continue
        archive = next(a for a in cache["archives"] if a["name"].startswith(project["stage"] + "_"))
        declaration = next(p for p in index["projects"] if p["stage"] == project["stage"])
        recipe = declaration["recipe"]
        if declaration["archiveSha256"] != archive["sha256"]:
            raise ValueError("Source declaration evidence changed.")
        if recipe:
            recipe_file = (ROOT / "distribution/ffmpeg/build-recipes" / recipe["script"]).resolve()
            if (not recipe_file.is_relative_to(ROOT / "distribution/ffmpeg/build-recipes") or
                    cached_git.digest(recipe_file) != recipe["sha256"]):
                raise ValueError("Source recipe evidence changed.")
        projects.append(verify_project(project, archive, git, environment, declaration))
        print("Verified cached modules: " + project["stage"], flush=True)
    modules = [m for p in projects for m in p["modules"]]
    links = [link for p in projects for link in p["gitlinks"]]
    report = {
        "completed": True, "passed": all(p["passed"] for p in projects), "releaseCleared": False,
        "artifactSha256": cache["artifactSha256"], "projects": projects,
        "summary": {
            "initializedModuleTrees": len(modules),
            "matchedBlobs": sum(m["matchedBlobs"] for m in modules),
            "crlfOnlyFiles": sum(len(m["crlfOnlyFiles"]) for m in modules),
            "modulesWithTrackedDifferences": sum(not m["passed"] for m in modules),
            "parentGitlinksMatched": sum(link["status"] == "matches-parent" for link in links),
            "parentGitlinksDifferent": sum(link["status"] == "different-from-parent" for link in links),
            "differentGitlinksWithRecipeOverride": sum("recipeOverride" in link for link in links),
            "parentGitlinksNotInitialized": sum(link["status"] == "not-initialized-in-cache" for link in links),
        },
        "limitations": [
            "passed concerns initialized module working-tree content, not all parent revision declarations.",
            "Uninitialized modules can be unused tests or replaced dependencies; recipe/build evidence is needed.",
            "A module may deliberately override the parent gitlink; differing revisions remain recorded.",
            "This does not identify the selected linked dependency graph or approve a public release.",
        ],
    }
    (ROOT / "test-results/ffmpeg-submodules.json").write_text(json.dumps(report, indent=2) + "\n", "utf-8")
    print(json.dumps({k: v for k, v in report.items() if k != "projects"}, indent=2))


if __name__ == "__main__":
    verify()
