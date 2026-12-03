"""Resolve declared upstream tags anonymously, without loading cached Git config."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile
import hashlib

ROOT = Path(__file__).resolve().parent.parent


def verify():
    manifest = json.loads((ROOT / "licenses/source-manifest.json").read_text("utf-8"))
    review = json.loads((ROOT / "test-results/ffmpeg-source-review.json").read_text("utf-8"))
    if not review["passed"] or review["artifactSha256"] != manifest["upstreamBuild"]["sourceCache"]["sha256"]:
        raise ValueError("Verified source review required.")
    recipe = next(a for a in manifest["archives"] if manifest["upstreamBuild"]["recipeCommit"] in a["file"])
    archive = ROOT / ".runtime/third-party-sources" / recipe["file"]
    if hashlib.sha256(archive.read_bytes()).hexdigest() != recipe["sha256"]:
        raise ValueError("Recipe changed.")
    projects = {p["stage"]: p for p in review["projects"]}
    declarations = []
    with tarfile.open(archive, "r:gz") as tar:
        for item in tar:
            if not item.isfile() or "/scripts.d/" not in item.name or not item.name.endswith(".sh"):
                continue
            stage = Path(item.name).stem
            if stage not in projects:
                continue
            literals = dict(re.findall(r'^(SCRIPT_[A-Z0-9_]+)="([^"\r\n]*)"',
                                       tar.extractfile(item).read().decode(), re.M))
            for key, repo in literals.items():
                if not re.fullmatch(r"SCRIPT_REPO\d*", key):
                    continue
                revision = literals.get("SCRIPT_COMMIT" + key.removeprefix("SCRIPT_REPO"))
                if not revision or re.fullmatch(r"[a-f0-9]{40}", revision):
                    continue
                if not re.fullmatch(r"https://github\.com/[\w.-]+/[\w.-]+(?:\.git)?", repo):
                    raise ValueError("Only anonymous official GitHub repositories are supported for tag checks.")
                if not re.fullmatch(r"[\w.-]+", revision) or revision.startswith("-"):
                    raise ValueError("Unexpected tag.")
                declarations.append((stage, repo, revision))
    with tempfile.TemporaryDirectory(prefix="Nuvylen-tags-", dir=ROOT / ".runtime") as temporary:
        environment = {key: value for key, value in os.environ.items()
                       if not key.startswith("GIT_")}
        environment.update({
            "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "Never",
            "GIT_NO_REPLACE_OBJECTS": "1", "GIT_NO_LAZY_FETCH": "1",
        })

        def check(declaration):
            stage, repo, tag = declaration
            process = subprocess.run([
                "git", "-c", "credential.helper=", "-c", "core.hooksPath=" + temporary,
                "-c", "protocol.allow=never", "-c", "protocol.https.allow=always",
                "ls-remote", "--tags", repo, "refs/tags/" + tag, "refs/tags/" + tag + "^{}",
            ], cwd=temporary, env=environment, capture_output=True, timeout=60,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            refs = [line.split() for line in process.stdout.decode().splitlines()]
            if any(len(row) != 2 or not re.fullmatch(r"[a-f0-9]{40}", row[0]) or
                   row[1] not in {"refs/tags/" + tag, "refs/tags/" + tag + "^{}"} for row in refs):
                raise ValueError("Unexpected tag response.")
            resolved = next((row[0] for row in refs if row[1].endswith("^{}")),
                            refs[0][0] if refs else None)
            head_matches = any(m.get("origin") == repo and m.get("head") == resolved
                               for m in projects[stage].get("gitMetadata", {}).values())
            return {"stage": stage, "repository": repo, "tag": tag, "refs": refs,
                    "resolvedCommit": resolved, "headMatches": head_matches, "exitCode": process.returncode}

        with ThreadPoolExecutor(max_workers=3) as executor:
            results = list(executor.map(check, declarations))
    result = {
        "passed": bool(results) and all(r["headMatches"] and r["exitCode"] == 0 for r in results),
        "releaseCleared": False, "artifactSha256": review["artifactSha256"],
        "checkedAt": datetime.now(timezone.utc).isoformat(), "results": results,
        "scope": "Anonymous upstream tag-to-commit observation; tag names remain mutable.",
    }
    (ROOT / "test-results/ffmpeg-tag-correspondence.json").write_text(
        json.dumps(result, indent=2) + "\n", "utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    verify()
