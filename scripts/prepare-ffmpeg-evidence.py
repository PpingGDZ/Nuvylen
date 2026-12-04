"""Prepare review materials for source distribution, without approving release.

Consumes the hashed local cache review; never executes downloaded scripts,
extracts Git repositories, or writes source-cache contents into the application.
"""
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import tarfile

ROOT = Path(__file__).resolve().parent.parent


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def safe_path(base, relative):
    parts = PurePosixPath(relative).parts
    if not parts or relative.startswith("/") or "\\" in relative or any(
            p in {"..", "."} or ":" in p for p in parts):
        raise ValueError("Invalid evidence path.")
    candidate = base.joinpath(*parts)
    if not candidate.resolve().is_relative_to(base.resolve()):
        raise ValueError("Evidence path escapes its root.")
    for parent in (candidate, *candidate.parents):
        if parent.is_symlink():
            raise ValueError("Linked evidence paths are not supported.")
        if parent == ROOT:
            break
    return candidate


def prepare_additional_notices(output, manifest, supplements):
    """Retain notices from separately collected fixed source archives."""
    notice_count = notice_bytes = source_count = 0
    for collection in supplements.get("preparedSources", {}).get("supplementalSourceCollections", []):
        name = collection["name"]
        if not re.fullmatch(r"[\w.+-]+", name) or not collection.get("sourceCollected"):
            raise ValueError("Invalid supplemental source collection.")
        relative = "prepared-upstream/" + collection["retainedArchive"]
        record = next((a for a in manifest["archives"] if a["file"] == relative), None)
        archive = safe_path(ROOT / ".runtime/third-party-sources", relative)
        metadata = collection["sourceArchive"]
        if (record is None or record["sha256"] != metadata["sha256"] or
                record["size"] != metadata["size"] or record["url"] != metadata["url"] or
                archive.stat().st_size != metadata["size"] or metadata["size"] > 128 * 1024**2):
            raise ValueError("Supplemental source does not match the manifest.")
        if sha256(archive.read_bytes()) != metadata["sha256"]:
            raise ValueError("Supplemental source archive changed.")
        expected = {n["sourcePath"]: n for n in collection["noticeCandidates"]}
        if not expected or len(expected) != len(collection["noticeCandidates"]):
            raise ValueError("Missing or duplicate supplemental notices.")
        found = set()
        with tarfile.open(archive, "r|gz") as tar:
            for item in tar:
                source_path = "/".join(PurePosixPath(item.name).parts[1:])
                if source_path not in expected:
                    continue
                notice = expected[source_path]
                if source_path in found or not item.isfile() or item.size > 1024**2:
                    raise ValueError("Invalid supplemental notice member.")
                data = tar.extractfile(item).read()
                if (len(data) != notice["bytes"] or sha256(data) != notice["sha256"] or
                        data != notice["text"].encode("utf-8")):
                    raise ValueError("Supplemental notice differs from its source archive.")
                target = safe_path(output, f"additional-source-notices/{name}/{source_path}")
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
                # The distributed index points to the byte-exact notice file.
                notice.pop("text")
                notice["file"] = target.relative_to(output).as_posix()
                notice_count += 1
                notice_bytes += len(data)
                found.add(source_path)
        if found != expected.keys():
            raise ValueError("A supplemental notice is missing from its source.")
        source_count += 1
    return {"sources": source_count, "noticeCandidates": notice_count, "noticeBytes": notice_bytes}


def prepare():
    manifest = json.loads((ROOT / "licenses/source-manifest.json").read_text("utf-8"))
    upstream = manifest["upstreamBuild"]
    review = json.loads((ROOT / "test-results/ffmpeg-source-review.json").read_text("utf-8"))
    cache = json.loads((ROOT / "test-results/ffmpeg-source-cache.json").read_text("utf-8"))
    if not review["passed"] or review["artifactSha256"] != upstream["sourceCache"]["sha256"]:
        raise ValueError("A verified review is required.")
    if not cache["passed"] or cache["artifactSha256"] != review["artifactSha256"]:
        raise ValueError("Cache and review do not match.")
    output = ROOT / "distribution/ffmpeg"
    output.mkdir(parents=True, exist_ok=True)
    safe_path(ROOT, "distribution/ffmpeg")
    recipe = next(a for a in manifest["archives"] if upstream["recipeCommit"] in a["file"])
    recipe_path = ROOT / ".runtime/third-party-sources" / recipe["file"]
    if sha256(recipe_path.read_bytes()) != recipe["sha256"]:
        raise ValueError("Recipe hash mismatch.")
    sources = {}
    toolchain = {}
    build_files = {}
    with tarfile.open(recipe_path, "r:gz") as tar:
        for item in tar:
            if not item.isfile() or item.size > 1024**2:
                continue
            relative = "/".join(PurePosixPath(item.name).parts[1:])
            if relative.startswith("scripts.d/") and relative.endswith(".sh"):
                text = tar.extractfile(item).read().decode("utf-8")
                literals = dict(re.findall(r'^(SCRIPT_[A-Z0-9_]+)="([^"\r\n]*)"', text, re.M))
                sources[PurePosixPath(relative).stem] = {
                    "script": relative, "sha256": sha256(text.encode()), "literals": literals}
                target = safe_path(output, "build-recipes/" + relative)
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(text, encoding="utf-8", newline="\n")
                build_files[relative] = sha256(text.encode())
            if relative in {
                "images/base-win64/ct-ng-config", "images/base-win64/Dockerfile",
                "images/base/Dockerfile", ".github/workflows/build.yml",
                "build.sh", "download.sh", "util/dl_functions.sh",
                "util/run_stage.sh",
                "images/base/git-mini-clone.sh", ".github/actions/merge-images/action.yml",
                "variants/defaults-lgpl-shared.sh",
                "variants/windows-install-shared.sh",
            } or relative.startswith(("patches/aom/", "patches/aribb24/")):
                data = tar.extractfile(item).read()
                target = safe_path(output, "build-recipes/" + relative)
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
                build_files[relative] = sha256(data)
                if relative.endswith("ct-ng-config"):
                    toolchain = dict(re.findall(r'^(CT_[A-Z0-9_]+)="([^"\r\n]*)"',
                                               data.decode(), re.M))
    projects = []
    notice_count = notice_bytes = 0
    supplements = {}
    for name, file in {
        "cachedGit": "ffmpeg-cached-git.json",
        "rustVendor": "ffmpeg-rust-vendor.json",
        "upstreamTags": "ffmpeg-tag-correspondence.json",
        "cachedSvn": "ffmpeg-svn-correspondence.json",
        "preparedSources": "ffmpeg-prepared-correspondence.json",
        "cachedSubmodules": "ffmpeg-submodules.json",
    }.items():
        source = ROOT / "test-results" / file
        if source.exists():
            evidence = json.loads(source.read_text("utf-8"))
            acceptable = evidence.get("completed") if name == "cachedSvn" else evidence.get("passed")
            if not acceptable or (
                    evidence.get("artifactSha256") != review["artifactSha256"]):
                raise ValueError("Supplemental evidence does not match the source cache.")
            supplements[name] = evidence
    build_state_path = ROOT / "test-results/ffmpeg-build-state.json"
    if build_state_path.exists():
        build_state = json.loads(build_state_path.read_text("utf-8"))
        pinned = upstream["dependencyBuildRecord"]
        artifact = safe_path(ROOT / ".runtime/third-party-sources", pinned["file"])
        if (not build_state.get("passed") or build_state.get("releaseCleared") is not False or
                build_state.get("buildRecordSha256") != pinned["sha256"] or
                build_state.get("sourceCacheSha256") != review["artifactSha256"] or
                build_state.get("recipeCommit") != upstream["recipeCommit"] or
                build_state.get("runId") != upstream["runId"] or
                build_state.get("jobId") != pinned["jobId"] or
                build_state.get("artifactId") != pinned["artifactId"] or
                artifact.stat().st_size != pinned["size"] or
                sha256(artifact.read_bytes()) != pinned["sha256"]):
            raise ValueError("Dependency build evidence differs from the pinned inputs.")
        dockerfile = safe_path(output, build_state["generatedDockerfile"])
        if sha256(dockerfile.read_bytes()) != build_state["dockerfileSha256"]:
            raise ValueError("Retained generated Dockerfile changed.")
        for relative, expected in build_state["recipeInputFiles"].items():
            if build_files.get(relative) != expected:
                raise ValueError("Selected recipe input was not retained correctly.")
        supplements["dependencyBuildRecord"] = build_state
    build_cache_path = ROOT / "test-results/ffmpeg-build-cache.json"
    if build_cache_path.exists():
        build_cache = json.loads(build_cache_path.read_text("utf-8"))
        pinned = upstream["dependencyBuildRecord"]
        if (not build_cache.get("passed") or build_cache.get("releaseCleared") is not False or
                build_cache.get("buildRecordSha256") != pinned["sha256"] or
                build_cache.get("sourceCacheSha256") != review["artifactSha256"] or
                build_cache.get("recipeCommit") != upstream["recipeCommit"] or
                build_cache.get("runId") != upstream["runId"]):
            raise ValueError("Selected build-layer evidence differs from the pinned inputs.")
        for key, evidence in build_cache["blobs"].items():
            pin = pinned["supplementalBlobs"][key]
            source = safe_path(ROOT / ".runtime/third-party-sources", pin["file"])
            if (pin["size"] != evidence["size"] or pin["sha256"] != evidence["sha256"] or
                    source.stat().st_size != pin["size"]):
                raise ValueError("Selected build-layer blob pin differs.")
            with source.open("rb") as stream:
                if hashlib.file_digest(stream, "sha256").hexdigest() != pin["sha256"]:
                    raise ValueError("Selected build-layer blob changed.")
        retained = [
            notice for crate in build_cache["rav1e"]["registryCrates"]
            for notice in crate["noticeCandidates"]
        ] + build_cache["installedLibraries"]["pkgconfigFiles"] + build_cache["installedLibraries"]["noticeCandidates"]
        for entry in retained:
            data = safe_path(output, entry["file"]).read_bytes()
            if len(data) != entry["bytes"] or sha256(data) != entry["sha256"]:
                raise ValueError("Retained build-layer metadata or notice changed.")
        supplements["selectedBuildLayers"] = build_cache
    rust_notices_path = ROOT / "test-results/ffmpeg-rust-notices.json"
    if rust_notices_path.exists():
        rust_notices = json.loads(rust_notices_path.read_bytes())
        if (not rust_notices.get("passed") or rust_notices.get("releaseCleared") is not False or
                rust_notices["buildCacheReportSha256"] != sha256(build_cache_path.read_bytes()) or
                rust_notices["upstreamSources"] != manifest["supplementalRustNoticeSources"] or
                rust_notices["registryLayerSha256"] !=
                upstream["dependencyBuildRecord"]["supplementalBlobs"]["rav1eLayer"]["sha256"]):
            raise ValueError("Supplemental Rust notice evidence is stale or differs from its inputs.")
        for pin in rust_notices["upstreamSources"].values():
            source = safe_path(ROOT / ".runtime/third-party-sources", pin["file"])
            if source.stat().st_size != pin["size"] or sha256(source.read_bytes()) != pin["sha256"]:
                raise ValueError("Supplemental Rust notice source changed.")
        for package in rust_notices["packages"]:
            for notice in package["noticeCandidates"]:
                data = safe_path(output, notice["file"]).read_bytes()
                if len(data) != notice["bytes"] or sha256(data) != notice["sha256"]:
                    raise ValueError("Supplemental Rust notice changed.")
        supplements["rustUpstreamNotices"] = rust_notices
    generated_path = ROOT / "test-results/ffmpeg-generated-source.json"
    if generated_path.exists():
        generated = json.loads(generated_path.read_bytes())
        if (not generated.get("passed") or generated.get("releaseCleared") is not False or
                generated.get("sourceCacheSha256") != review["artifactSha256"] or
                generated.get("recipeCommit") != upstream["recipeCommit"] or
                generated.get("runId") != upstream["runId"]):
            raise ValueError("Prepared LAME evidence differs from the selected build.")
        archive = generated["archive"]
        cached = next((a for a in cache["archives"] if a["name"] == archive["name"]), None)
        if cached is None or any(cached[k] != archive[k] for k in ("bytes", "sha256")):
            raise ValueError("Prepared LAME evidence references a different cache archive.")
        recipe = generated["recipe"]
        if sha256(safe_path(ROOT, recipe["file"]).read_bytes()) != recipe["sha256"]:
            raise ValueError("Prepared LAME recipe changed.")
        delta = generated["retainedDelta"]
        delta_data = safe_path(ROOT, delta["file"]).read_bytes()
        if len(delta_data) != delta["bytes"] or sha256(delta_data) != delta["sha256"]:
            raise ValueError("Retained LAME preparation delta changed.")
        distributed = safe_path(output, "generated-source/LAME_PREPARATION.json")
        if distributed.read_bytes() != generated_path.read_bytes():
            raise ValueError("Distributed LAME evidence differs from its verified report.")
        supplements["generatedSourcePreparation"] = generated
    final_path = ROOT / "test-results/ffmpeg-final-build.json"
    if final_path.exists():
        final = json.loads(final_path.read_bytes())
        if (not final.get("passed") or final.get("releaseCleared") is not False or
                final.get("sourceCacheSha256") != review["artifactSha256"] or
                final.get("recipeCommit") != upstream["recipeCommit"] or
                final.get("runId") != upstream["runId"] or
                final.get("installedMetadataReportSha256") != sha256(build_cache_path.read_bytes())):
            raise ValueError("Original final-build evidence is stale or differs from its inputs.")
        for entry in final["logInputs"].values():
            data = safe_path(ROOT, entry["localFile"]).read_bytes()
            if len(data) != entry["bytes"] or sha256(data) != entry["sha256"]:
                raise ValueError("Original job log fragment changed.")
        if safe_path(output, "FINAL_BUILD.json").read_bytes() != final_path.read_bytes():
            raise ValueError("Distributed final-build evidence differs from its report.")
        supplements["originalFinalBuild"] = final
    runtime_path = ROOT / "test-results/ffmpeg-rust-runtime.json"
    if runtime_path.exists():
        runtime = json.loads(runtime_path.read_bytes())
        if (not runtime.get("passed") or runtime.get("releaseCleared") is not False or
                runtime.get("recipeCommit") != upstream["recipeCommit"] or
                runtime.get("runId") != upstream["runId"] or
                runtime.get("buildCacheReportSha256") != sha256(build_cache_path.read_bytes()) or
                runtime.get("originalInstalledLayerSha256") !=
                upstream["dependencyBuildRecord"]["supplementalBlobs"]["installedLibrariesLayer"]["sha256"] or
                runtime.get("upstreamDistributions") != manifest["supplementalRustRuntimeSources"]):
            raise ValueError("Rust runtime source evidence is stale or differs from its inputs.")
        for entry in runtime["upstreamDistributions"].values():
            source = safe_path(ROOT / ".runtime/third-party-sources", entry["file"])
            if source.stat().st_size != entry["size"]:
                raise ValueError("Rust source/reference archive size changed.")
            with source.open("rb") as stream:
                if hashlib.file_digest(stream, "sha256").hexdigest() != entry["sha256"]:
                    raise ValueError("Rust source/reference archive changed.")
        for entry in runtime["noticeCandidates"]:
            data = safe_path(output, entry["file"]).read_bytes()
            if len(data) != entry["bytes"] or sha256(data) != entry["sha256"]:
                raise ValueError("Retained Rust runtime source notice changed.")
        if safe_path(output, "RUST_RUNTIME.json").read_bytes() != runtime_path.read_bytes():
            raise ValueError("Distributed Rust runtime evidence differs from its report.")
        supplements["rustRuntimeSourceNotices"] = runtime
    additional_notices = prepare_additional_notices(output, manifest, supplements)
    for project in review["projects"]:
        stage = project["stage"]
        if not re.fullmatch(r"[\w.+-]+", stage):
            raise ValueError("Invalid stage name.")
        archive = next(a for a in cache["archives"] if a["sha256"] == project["archiveSha256"]
                       and a["name"].startswith(stage + "_"))
        declarations = []
        literals = sources.get(stage, {}).get("literals", {})
        for key, repo in literals.items():
            if not re.fullmatch(r"SCRIPT_REPO\d*", key):
                continue
            suffix = key.removeprefix("SCRIPT_REPO")
            if not re.fullmatch(r"https://[^@\s?#]+", repo):
                raise ValueError("Unexpected upstream source location.")
            revision = literals.get("SCRIPT_COMMIT" + suffix)
            matching = [root for root, metadata in project.get("gitMetadata", {}).items()
                        if metadata.get("origin") == repo and metadata.get("head") == revision]
            tag = next((entry for entry in supplements.get("upstreamTags", {}).get("results", [])
                        if entry["stage"] == stage and entry["tag"] == revision and
                        entry.get("headMatches") and entry.get("exitCode") == 0), None)
            if tag:
                matching = [root for root, metadata in project.get("gitMetadata", {}).items()
                            if metadata.get("origin") == repo and
                            any(ref[0] == metadata.get("head") for ref in tag["refs"])]
            svn = next((entry for entry in supplements.get("cachedSvn", {}).get("projects", [])
                        if entry["stage"] == stage and
                        entry.get("sourceLocationMatches") and entry.get("baseRevisionMatches") and
                        repo == entry["repository"] + "/" + entry["subtree"] and
                        str(entry["expectedRevision"]) == literals.get("SCRIPT_REV" + suffix)), None)
            prepared = next((entry for entry in supplements.get("preparedSources", {}).get("projects", [])
                             if entry["stage"] == stage and entry.get("passed") and
                             entry["repository"] == repo and entry["revision"] == revision and
                             entry["archiveSha256"] == archive["sha256"] and
                             entry.get("declaredMirror") == literals.get("SCRIPT_MIRROR" + suffix)), None)
            declarations.append({
                "repository": repo, "revision": revision,
                "svnRevision": literals.get("SCRIPT_REV" + suffix),
                "mercurialRevision": literals.get("SCRIPT_HGREV" + suffix),
                "matchingCachedGitRoots": matching,
                "svnTrackedFilesMatch": svn["passed"] if svn else None,
                "preparedSourceMatch": prepared["name"] if prepared else None,
                "retainedGeneratedDelta": (
                    supplements["generatedSourcePreparation"]["retainedDelta"]["file"]
                    if stage == "50-libmp3lame" and "generatedSourcePreparation" in supplements else None
                ),
                "status": "prepared-source-files-match" if prepared else
                          ("upstream-tag-and-head-match" if tag else "head-metadata-matches")
                          if matching else "svn-base-metadata-matches" if svn else "manual-correspondence-review",
            })
        notices = []
        for notice in project["licenseCandidates"]:
            source = safe_path(ROOT, notice["file"])
            data = source.read_bytes()
            if len(data) != notice["bytes"] or sha256(data) != notice["sha256"]:
                raise ValueError("A notice changed after review.")
            relative = PurePosixPath(notice["sourcePath"]).as_posix().removeprefix("./")
            target = safe_path(output, f"notice-candidates/{stage}/{relative}")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            notices.append({"file": target.relative_to(output).as_posix(),
                            "sha256": notice["sha256"], "bytes": len(data),
                            "scope": notice.get("scope", "complete-notice-file")})
            notice_count += 1
            notice_bytes += len(data)
        projects.append({
            "stage": stage, "archive": archive["name"], "archiveSha256": archive["sha256"],
            "recipe": sources.get(stage), "sourceDeclarations": declarations,
            "gitMetadata": project.get("gitMetadata", {}),
            "matchingEnabledConfigureFlags": project["matchingEnabledFlags"],
            "licenseCandidates": notices,
            "submoduleDeclarations": project["submoduleDeclarations"],
            "clearance": "pending",
        })
    # Source metadata only: no config logs, machine paths, user credentials or
    # downloaded executable files enter this directory.
    result = {
        "schemaVersion": 1, "releaseCleared": False, "scope": "source-review-evidence-superset",
        "upstreamBuild": upstream, "ffmpegSha256": review["ffmpegSha256"],
        "ffmpegConfigureOutput": review["buildConfiguration"],
        "buildRecipeFiles": build_files,
        "toolchainDeclaredConfiguration": toolchain,
        "toolchainLimitation": "Recipe configuration is not proof of the actual build-image toolchain.",
        "projects": projects,
        "supplementalEvidence": supplements,
        "limitations": review["limitations"] + [
            "This cache includes disabled targets and GPL/nonfree variants; their presence does not prove they are linked.",
            "The included scripts are source evidence only. They are never executed by Nuvylen.",
            "Git HEAD and SVN base matches are metadata evidence; supplemental reports separately record file correspondence.",
            "These notices and the index do not replace the complete corresponding source archives.",
        ],
    }
    (output / "SOURCE_INDEX.json").write_text(json.dumps(result, indent=2) + "\n", "utf-8")
    matched = sum(d["status"] in {"head-metadata-matches", "upstream-tag-and-head-match"} for p in projects
                  for d in p["sourceDeclarations"])
    manual = [{"stage": p["stage"], "source": d}
              for p in projects for d in p["sourceDeclarations"]
              if d["status"] == "manual-correspondence-review"]
    report = {"passed": True, "releaseCleared": False, "projects": len(projects),
              "noticeCandidates": notice_count, "noticeBytes": notice_bytes,
              "matchingGitDeclarations": matched, "manualSourceDeclarations": manual,
              "matchingSvnBaseDeclarations": sum(d["status"] == "svn-base-metadata-matches"
                                               for p in projects for d in p["sourceDeclarations"]),
              "matchingPreparedDeclarations": sum(d["status"] == "prepared-source-files-match"
                                                 for p in projects for d in p["sourceDeclarations"]),
              "additionalSources": additional_notices,
              "enabledRecipeMatches": sum(bool(p["matchingEnabledConfigureFlags"]) for p in projects),
              "output": output.relative_to(ROOT).as_posix()}
    (ROOT / "test-results/ffmpeg-distribution-evidence.json").write_text(
        json.dumps(report, indent=2) + "\n", "utf-8")
    print(json.dumps({k: v for k, v in report.items() if k != "manualSourceDeclarations"}, indent=2))


if __name__ == "__main__":
    prepare()
