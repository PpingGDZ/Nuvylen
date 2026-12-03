"""Compare cached working-tree blobs with their cryptographically pinned Git tree.

Only Git object files are materialized, in an isolated temporary directory.
Downloaded configuration, hooks and executables are never installed or run.
"""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parent.parent


def digest(file):
    value = hashlib.sha256()
    with file.open("rb") as stream:
        for block in iter(lambda: stream.read(1024**2), b""):
            value.update(block)
    return value.hexdigest()


def git_hash(kind, data):
    return hashlib.sha1(kind.encode() + b" " + str(len(data)).encode() + b"\0" + data).hexdigest()


def tree_digest(entries):
    tree = {}
    for mode, object_id, name in entries:
        cursor = tree
        pieces = name.split(b"/")
        for piece in pieces[:-1]:
            cursor = cursor.setdefault(piece, {})
        if pieces[-1] in cursor:
            raise ValueError("Duplicate Git tree path.")
        cursor[pieces[-1]] = (mode, object_id)

    def build(node):
        rows = []
        for name, value in node.items():
            if isinstance(value, dict):
                rows.append((name + b"/", b"40000 " + name + b"\0" + bytes.fromhex(build(value))))
            else:
                mode, object_id = value
                rows.append((name, mode + b" " + name + b"\0" + bytes.fromhex(object_id)))
        return git_hash("tree", b"".join(row for _, row in sorted(rows)))

    return build(tree)


def verify():
    review = json.loads((ROOT / "test-results/ffmpeg-source-review.json").read_text("utf-8"))
    cache = json.loads((ROOT / "test-results/ffmpeg-source-cache.json").read_text("utf-8"))
    manifest = json.loads((ROOT / "licenses/source-manifest.json").read_text("utf-8"))
    if not review["passed"] or not cache["passed"] or review["artifactSha256"] != \
            manifest["upstreamBuild"]["sourceCache"]["sha256"] or \
            cache["artifactSha256"] != review["artifactSha256"]:
        raise ValueError("Trusted cache review is required.")
    git = shutil.which("git")
    if not git:
        raise ValueError("Git is required for read-only object inspection.")
    environment = {k: v for k, v in os.environ.items() if not k.upper().startswith("GIT_")}
    environment.update(GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull,
                       GIT_TERMINAL_PROMPT="0", GIT_NO_REPLACE_OBJECTS="1",
                       GIT_NO_LAZY_FETCH="1", GIT_OPTIONAL_LOCKS="0")
    results = []
    for project in review["projects"]:
        stage = project["stage"]
        roots = {root: metadata for root, metadata in project["gitMetadata"].items()
                 if metadata.get("head")}
        if not roots:
            results.append({"stage": stage, "status": "no-git-head-evidence"})
            continue
        archive = next(x for x in cache["archives"] if x["name"].startswith(stage + "_"))
        source = ROOT / archive["file"]
        if digest(source) != archive["sha256"]:
            raise ValueError("Cache archive changed.")
        # Temporary object stores never inherit upstream configuration/hooks.
        with tempfile.TemporaryDirectory(prefix="Nuvylen-git-evidence-", dir=ROOT / ".runtime") as temp:
            temp = Path(temp)
            stores = {root: temp / str(i) for i, root in enumerate(roots)}
            for store in stores.values():
                (store / "objects").mkdir(parents=True)
                (store / "refs").mkdir()
                (store / "HEAD").write_text("ref: refs/heads/unused\n", "ascii")
            blobs = {}
            copied_bytes = 0
            with tarfile.open(source, "r|xz") as tar:
                for item in tar:
                    pieces = PurePosixPath(item.name).parts
                    if item.name.startswith("/") or ".." in pieces:
                        raise ValueError("Unsafe archive path.")
                    if ".git" in pieces:
                        at = pieces.index(".git")
                        root = "/".join(pieces[:at]) or "."
                        suffix = "/".join(pieces[at + 1:])
                        if root in stores and item.isfile() and re.fullmatch(
                                r"objects/(?:[a-f0-9]{2}/[a-f0-9]{38}|pack/pack-[a-f0-9]{40}\.(?:pack|idx))",
                                suffix):
                            copied_bytes += item.size
                            if item.size > 1024**3 or copied_bytes > 2 * 1024**3:
                                raise ValueError("Git object data exceeds bounds.")
                            target = stores[root] / suffix
                            target.parent.mkdir(parents=True, exist_ok=True)
                            with target.open("xb") as stream:
                                shutil.copyfileobj(tar.extractfile(item), stream, 1024**2)
                        continue
                    name = "/".join(pieces)
                    if item.isfile():
                        stream = tar.extractfile(item)
                        if item.size <= 8 * 1024**2:
                            data = stream.read()
                            blobs[name] = {"raw": git_hash("blob", data),
                                           "lf": git_hash("blob", data.replace(b"\r\n", b"\n"))}
                        else:
                            value = hashlib.sha1(b"blob " + str(item.size).encode() + b"\0")
                            for block in iter(lambda: stream.read(1024**2), b""):
                                value.update(block)
                            blobs[name] = {"raw": value.hexdigest()}
                    elif item.issym():
                        blobs[name] = {"raw": git_hash("blob", item.linkname.encode("utf-8"))}
            root_results = []
            for root, metadata in roots.items():
                head = metadata["head"]
                if not re.fullmatch(r"[a-f0-9]{40}", head):
                    raise ValueError("Invalid Git commit.")
                command = [git, "--no-replace-objects", f"--git-dir={stores[root]}",
                           "-c", "core.hooksPath=disabled", "-c", "core.fsmonitor=false"]
                def run(*args):
                    result = subprocess.run(command + list(args), env=environment,
                                            capture_output=True, timeout=30)
                    if result.returncode:
                        raise ValueError("Git object evidence could not be read.")
                    return result.stdout
                commit = run("cat-file", "commit", head)
                if git_hash("commit", commit) != head:
                    raise ValueError("Git commit hash mismatch.")
                expected_tree = re.match(rb"tree ([a-f0-9]{40})\n", commit)[1].decode()
                raw_entries = run("ls-tree", "-rz", "--full-tree", head)
                entries = []
                for row in raw_entries.split(b"\0"):
                    if not row:
                        continue
                    attributes, name = row.split(b"\t", 1)
                    mode, kind, object_id = attributes.split(b" ")
                    entries.append((mode, object_id.decode(), name))
                if tree_digest(entries) != expected_tree:
                    raise ValueError("Git tree does not match the verified commit.")
                changed, missing, gitlinks, line_endings = [], [], [], []
                matched = 0
                for mode, object_id, name in entries:
                    relative = name.decode("utf-8", errors="strict")
                    full = relative if root == "." else root + "/" + relative
                    if mode == b"160000":
                        gitlinks.append({"path": relative, "commit": object_id})
                    elif full not in blobs:
                        missing.append(relative)
                    elif blobs[full]["raw"] != object_id:
                        if blobs[full].get("lf") == object_id:
                            line_endings.append(relative)
                        else:
                            changed.append(relative)
                    else:
                        matched += 1
                root_results.append({"root": root, "commit": head, "tree": expected_tree,
                    "matchedBlobs": matched, "changedTrackedFiles": changed,
                    "missingTrackedFiles": missing, "crlfOnlyFiles": line_endings, "gitlinks": gitlinks,
                    "status": ("tracked-blobs-match-with-crlf" if line_endings else "tracked-blobs-match")
                    if not changed and not missing else "working-tree-differences"})
            results.append({"stage": stage, "status": "inspected", "roots": root_results})
        print(f"Verified Git evidence: {stage}", flush=True)
    report = {"passed": True, "releaseCleared": False,
              "artifactSha256": review["artifactSha256"], "projects": results,
              "limitations": [
                  "Tag names still require independent resolution to the recorded commit.",
                  "Differences can be generated or patched source and need review.",
                  "Nested submodule source, non-Git archives and untracked generated/vendor files need separate review.",
                  "Tracked blob equality does not determine license compatibility or prove the linked binary was built from this tree.",
              ]}
    (ROOT / "test-results/ffmpeg-cached-git.json").write_text(json.dumps(report, indent=2) + "\n", "utf-8")
    roots = [r for p in results for r in p.get("roots", [])]
    print(json.dumps({"passed": True, "roots": len(roots),
        "matchingTrees": sum(r["status"] == "tracked-blobs-match" for r in roots),
        "matchingTreesWithCrlfOnly": sum(r["status"] == "tracked-blobs-match-with-crlf" for r in roots),
        "treesWithOtherDifferences": sum(r["status"] == "working-tree-differences" for r in roots),
        "releaseCleared": False}), flush=True)


if __name__ == "__main__":
    verify()
