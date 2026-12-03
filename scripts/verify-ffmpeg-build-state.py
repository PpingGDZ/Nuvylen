"""Inspect the pinned upstream dependency build record without running it.

Keep only selected source/build metadata in the source preview. Raw traces,
runner paths, signed download URLs and image layers are not exported.
"""
import base64
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import tarfile

ROOT = Path(__file__).resolve().parent.parent
RECORD_SHA256 = "981f20d14342c8cbdaeeff6fb920e92a60ce2af2c5f3f5b727dd1606b32640c9"
RECORD_SIZE = 281121
RECIPE = "7f2a6b1050d302144de8366afa37a75e46f326aa"
RESULT = "525e8fcf0928fe41392098aa362c441e867b27c76787ae055e4742564c8a9cfb"
BASE = "426c3b4df95e3212815c8d285196e45d3c75931b3f228394b873bbfd62ff6cd5"
BUILD_REF = "ddazvz27wll0ep553tiixlbjj"


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def local_path(relative):
    parts = PurePosixPath(relative).parts
    if (not parts or relative.startswith("/") or "\\" in relative or
            any(p in {".", ".."} or ":" in p for p in parts)):
        raise ValueError("Invalid local evidence path.")
    result = ROOT.joinpath(*parts)
    if not result.resolve().is_relative_to(ROOT):
        raise ValueError("Evidence path leaves the workspace.")
    for parent in (result, *result.parents):
        if parent.is_symlink() or (hasattr(parent, "is_junction") and parent.is_junction()):
            raise ValueError("Linked evidence paths are unsupported.")
        if parent == ROOT:
            break
    return result


def read_record(path):
    if path.stat().st_size != RECORD_SIZE or sha256(path.read_bytes()) != RECORD_SHA256:
        raise ValueError("Build record does not match the pinned upstream artifact.")
    members = {}
    total = 0
    with tarfile.open(path, "r|gz") as tar:
        for count, item in enumerate(tar, 1):
            name = item.name
            total += item.size
            if count > 32 or total > 16 * 1024**2 or item.size > 8 * 1024**2:
                raise ValueError("Oversized build record.")
            if item.isdir() and name in {"blobs", "blobs/sha256"}:
                continue
            if (not item.isfile() or name in members or
                    not re.fullmatch(r"(?:index\.json|oci-layout|blobs/sha256/[a-f0-9]{64})", name)):
                raise ValueError("Unexpected, linked or duplicate build-record member.")
            data = tar.extractfile(item).read(item.size + 1)
            if len(data) != item.size:
                raise ValueError("Truncated build-record member.")
            if name.startswith("blobs/") and sha256(data) != name.rsplit("/", 1)[-1]:
                raise ValueError("OCI blob hash mismatch.")
            members[name] = data
    if len(members) != 8 or json.loads(members["oci-layout"]) != {"imageLayoutVersion": "1.0.0"}:
        raise ValueError("Unexpected build-record layout.")
    return members


def referenced(members, descriptor):
    digest = descriptor["digest"]
    if not re.fullmatch(r"sha256:[a-f0-9]{64}", digest):
        raise ValueError("Unsupported OCI digest.")
    data = members["blobs/sha256/" + digest.removeprefix("sha256:")]
    if len(data) != descriptor["size"]:
        raise ValueError("OCI descriptor size mismatch.")
    return data


def verify():
    manifest = json.loads(local_path("licenses/source-manifest.json").read_text("utf-8"))
    upstream = manifest["upstreamBuild"]
    pinned = upstream["dependencyBuildRecord"]
    if (pinned["sha256"] != RECORD_SHA256 or pinned["size"] != RECORD_SIZE or
            pinned["artifactId"] != 14706857271 or pinned["jobId"] != 136842541121 or
            upstream["recipeCommit"] != RECIPE or upstream["runId"] != 44902425207):
        raise ValueError("Manifest build identity differs from the reviewed artifact.")
    record = read_record(local_path(".runtime/third-party-sources/" + pinned["file"]))
    index = json.loads(record["index.json"])
    if index["schemaVersion"] != 2 or len(index["manifests"]) != 1:
        raise ValueError("Unexpected build-record index.")
    layout = json.loads(referenced(record, index["manifests"][0]))
    history = json.loads(referenced(record, layout["config"]))
    for descriptor in layout["layers"]:
        referenced(record, descriptor)
    if (history["Ref"] != BUILD_REF or history["numCompletedSteps"] != history["numTotalSteps"] or
            history["FrontendAttrs"]["vcs:revision"] != RECIPE or
            history["FrontendAttrs"]["vcs:source"] != "https://github.com/FFmpeg-Builds/FFmpeg-Builds"):
        raise ValueError("Build history identity or completion differs.")
    result_descriptor = history["Result"]["ResultDeprecated"]
    if result_descriptor["digest"] != "sha256:" + RESULT:
        raise ValueError("Unexpected dependency image digest.")
    image = json.loads(referenced(record, result_descriptor))
    provenance_descriptor, = history["Result"]["Attestations"]
    provenance = json.loads(referenced(record, provenance_descriptor))
    definition = provenance["buildDefinition"]
    metadata = provenance["runDetails"]["metadata"]
    vcs = metadata["buildkit_metadata"]["vcs"]
    if vcs["revision"] != RECIPE or vcs["source"] != history["FrontendAttrs"]["vcs:source"]:
        raise ValueError("Provenance VCS identity differs.")
    dependency, = definition["resolvedDependencies"]
    if (dependency["digest"] != {"sha256": BASE} or
            dependency["uri"] != "pkg:docker/ghcr.io/ffmpeg-builds/ffmpeg-builds/base-win64@latest?platform=linux%2Famd64"):
        raise ValueError("Unexpected base image.")
    source, = metadata["buildkit_metadata"]["source"]["infos"]
    if source["filename"] != "Dockerfile":
        raise ValueError("Unexpected generated build source.")
    dockerfile = base64.b64decode(source["data"], validate=True)
    text = dockerfile.decode("utf-8")
    if not text.startswith("FROM ghcr.io/ffmpeg-builds/ffmpeg-builds/base-win64:latest AS base-layer\n"
                           "ENV TARGET=win64 VARIANT=lgpl-shared REPO=ffmpeg-builds/ffmpeg-builds ADDINS_STR=9.0 FFVER=900\n"):
        raise ValueError("Generated Dockerfile selects another target.")
    # Exporter metadata contains a JSON representation of the config, not the
    # exact config blob named by the image manifest. Do not equate their hashes.
    configuration = json.loads(history["ExporterResponse"]["containerimage.config"])
    config_pin = pinned["supplementalBlobs"]["imageConfig"]
    config_path = local_path(".runtime/third-party-sources/" + config_pin["file"])
    config_data = config_path.read_bytes()
    if (len(config_data) != config_pin["size"] or
            sha256(config_data) != config_pin["sha256"] or
            image["config"]["digest"] != "sha256:" + config_pin["sha256"] or
            image["config"]["size"] != len(config_data)):
        raise ValueError("Exact image config does not match the embedded manifest.")
    exact_config = json.loads(config_data)
    if (exact_config["config"] != configuration["config"] or
            exact_config["rootfs"]["type"] != configuration["rootfs"]["type"] or
            exact_config["rootfs"]["diff_ids"][:len(configuration["rootfs"]["diff_ids"])] !=
            configuration["rootfs"]["diff_ids"] or
            len(exact_config["rootfs"]["diff_ids"]) != len(image["layers"])):
        raise ValueError("Exact image config differs from the exporter config.")
    env = dict(entry.split("=", 1) for entry in configuration["config"]["Env"])
    if any(env.get(k) != v for k, v in {
            "TARGET": "win64", "VARIANT": "lgpl-shared", "ADDINS_STR": "9.0",
            "FFBUILD_RUST_TARGET": "x86_64-pc-windows-gnu"}.items()):
        raise ValueError("Exporter environment selects another target.")
    configure = env["FF_CONFIGURE"].split()
    if "--enable-gpl" in configure or "--enable-nonfree" in configure:
        raise ValueError("Unexpected GPL/nonfree configuration.")
    if env["FF_CONFIGURE"] not in text:
        raise ValueError("Exporter flags differ from the generated Dockerfile.")

    cache = json.loads(local_path("test-results/ffmpeg-source-cache.json").read_text("utf-8"))
    if not cache["passed"] or cache["artifactSha256"] != upstream["sourceCache"]["sha256"]:
        raise ValueError("A matching previously verified source inventory is required.")
    archives = {a["name"]: a for a in cache["archives"]}
    if len(archives) != len(cache["archives"]):
        raise ValueError("Duplicate source inventory names.")
    recipe = next(a for a in manifest["archives"] if RECIPE in a["file"])
    recipe_path = local_path(".runtime/third-party-sources/" + recipe["file"])
    if recipe_path.stat().st_size != recipe["size"] or sha256(recipe_path.read_bytes()) != recipe["sha256"]:
        raise ValueError("Recipe archive differs.")
    recipe_files = {}
    with tarfile.open(recipe_path, "r|gz") as tar:
        for item in tar:
            relative = "/".join(PurePosixPath(item.name).parts[1:])
            if (item.isfile() and item.size <= 1024**2 and
                    (relative.startswith(("scripts.d/", "patches/aom/", "patches/aribb24/")) or
                     relative == "util/run_stage.sh")):
                if relative in recipe_files:
                    raise ValueError("Duplicate recipe source.")
                recipe_files[relative] = tar.extractfile(item).read()

    cfg = definition["internalParameters"]["buildConfig"]
    steps = cfg["llbDefinition"]
    seen = set()
    executions = {}
    graph = []
    context_paths = []
    for step in steps:
        if step["id"] in seen:
            raise ValueError("Duplicate build step.")
        inputs = [value.split(":")[0] for value in step.get("inputs", [])]
        if not set(inputs) <= seen:
            raise ValueError("Build graph is not topologically ordered.")
        seen.add(step["id"])
        graph.append({"id": step["id"], "inputs": inputs,
                      "operations": sorted(step["op"]["Op"])})
        source_op = step["op"]["Op"].get("source", {})
        if source_op.get("identifier") == "local://context":
            context_paths.extend(json.loads(source_op["attrs"]["local.followpaths"]))
        execution = step["op"]["Op"].get("exec")
        if not execution or execution["meta"]["args"] != ["/bin/sh", "-c", "run_stage /stage.sh"]:
            continue
        selected_env = dict(e.split("=", 1) for e in execution["meta"]["env"])
        script = selected_env["SELF"]
        mounts = {m["dest"]: m for m in execution["mounts"]}
        if (script in executions or not mounts["/stage.sh"].get("readonly") or
                mounts["/stage.sh"]["selector"] != "/" + script):
            raise ValueError("Unexpected stage source mount.")
        executions[script] = {"step": step["id"], "mounts": mounts}
    declared = re.findall(r'^ENV SELF="([^"]+)" STAGENAME="([^"]+)"$', text, re.M)
    stages = []
    current = None
    for line in text.splitlines():
        match = re.fullmatch(r'ENV SELF="([^"]+)" STAGENAME="([^"]+)"', line)
        if match:
            script, stage = match.groups()
            if script not in recipe_files:
                raise ValueError("Stage is absent from the pinned recipe.")
            current = {"stage": stage, "script": script,
                       "recipeSha256": sha256(recipe_files[script]), "execution": None}
            stages.append(current)
        elif line.startswith("FROM "):
            current = None
        elif line.startswith("RUN --mount="):
            if current is None:
                raise ValueError("Stage execution has no declaration.")
            execution = executions[current["script"]]
            current["execution"] = execution["step"]
            mounted = re.findall(r"--mount=src=\.cache/downloads/([^, ]+),dst=/cache.tar.xz", line)
            if len(mounted) > 1:
                raise ValueError("Multiple cache inputs for a stage.")
            if mounted:
                name, = mounted
                archive = archives[name]
                mount = execution["mounts"]["/cache.tar.xz"]
                if (not mount.get("readonly") or mount["selector"] != "/.cache/downloads/" + name or
                        not name.startswith(current["stage"] + "_")):
                    raise ValueError("Dockerfile, graph and source inventory differ.")
                current["sourceArchive"] = {k: archive[k] for k in ("name", "bytes", "sha256")}
    if (len(stages) != len(declared) or len(stages) != 89 or
            set(executions) != {s["script"] for s in stages if s["execution"]}):
        raise ValueError("Stage graph coverage differs.")
    selected_archives = {s["sourceArchive"]["name"] for s in stages if s.get("sourceArchive")}
    if len(selected_archives) != 84:
        raise ValueError("Unexpected selected source count.")
    context_archives = {p.removeprefix(".cache/downloads/") for p in context_paths
                        if p.startswith(".cache/downloads/")}
    if context_archives != selected_archives:
        raise ValueError("Graph context differs from selected source mounts.")
    recipe_inputs = {}
    for source_path in context_paths:
        if source_path.startswith(".cache/"):
            continue
        matching = [p for p in recipe_files if p == source_path or p.startswith(source_path + "/")]
        if not matching:
            raise ValueError("Build context input is absent from the pinned recipe.")
        for relative in matching:
            recipe_inputs[relative] = sha256(recipe_files[relative])
    modules = json.loads(local_path("test-results/ffmpeg-submodules.json").read_text("utf-8"))
    if not modules["passed"] or modules["artifactSha256"] != cache["artifactSha256"]:
        raise ValueError("A matching cached-submodule report is required.")
    selected_stages = {s["stage"] for s in stages}
    module_scope = []
    for project in modules["projects"]:
        for link in project["gitlinks"]:
            if link["status"] == "not-initialized-in-cache":
                module_scope.append({
                    "stage": project["stage"], "parentRoot": link["parentRoot"],
                    "path": link["path"], "declaredCommit": link["declaredCommit"],
                    "stageDeclaredInRecord": project["stage"] in selected_stages,
                    "finalBuildUseVerified": False,
                })
    # Keep all hashes and declared edges, but not the raw invocation/traces.
    result = {
        "schemaVersion": 1, "passed": True, "releaseCleared": False,
        "scope": "pinned-upstream-dependency-build-record-and-selected-source-mounts",
        "runId": upstream["runId"], "jobId": pinned["jobId"], "artifactId": pinned["artifactId"],
        "buildRecordSha256": RECORD_SHA256, "sourceCacheSha256": cache["artifactSha256"],
        "recipeCommit": RECIPE, "buildRef": BUILD_REF,
        "startedOn": metadata["startedOn"], "finishedOn": metadata["finishedOn"],
        "target": "win64", "variant": "lgpl-shared", "addins": "9.0",
        "recordBlobCount": len(record) - 2,
        "cachedSteps": history["numCachedSteps"], "totalSteps": history["numTotalSteps"],
        "completedSteps": history["numCompletedSteps"],
        "dependencyImage": {"digest": "sha256:" + RESULT, "config": image["config"],
                            "layers": image["layers"], "baseDigest": "sha256:" + BASE,
                            "manifestRetainedAndVerified": True,
                            "exactConfigCollectedAndVerified": True,
                            "exporterRootfsLayerCount": len(configuration["rootfs"]["diff_ids"]),
                            "exactRootfsLayerCount": len(exact_config["rootfs"]["diff_ids"]),
                            "allLayersCollected": False,
                            "exactConfigAndLayersCollected": False},
        "provenanceCompleteness": metadata["buildkit_completeness"],
        "dockerfileSha256": sha256(dockerfile),
        "generatedDockerfile": "build-state/dependencies.Dockerfile",
        "selectedStageCount": len(stages), "selectedArchiveCount": len(selected_archives),
        "unselectedArchiveCount": len(archives) - len(selected_archives),
        "recipeInputFiles": recipe_inputs,
        "cachedUninitializedModuleScope": module_scope,
        "configureFlags": configure, "stages": stages, "buildGraph": graph,
        "rav1e": {"execution": executions["scripts.d/50-rav1e.sh"]["step"],
                  "finalLockfileCollected": False, "finalRegistrySourcesCollected": False},
        "limitations": [
            "The pinned artifact binds a recorded dependency build, not an independently signed attestation or reproduced final FFmpeg binary.",
            "Archive names and hashes are matched to the previously verified cache inventory; this check does not rehash the large cache or execute any source.",
            "Build stages and archive mounts are not a per-object final linked-library or license inventory.",
            "Most steps reused upstream cache. The final rav1e lockfile after cargo update cc is not retained here.",
            "The exact image config is verified against the embedded manifest. Only selected filesystem layers are collected separately; the complete image and compiler/runtime source coverage remain incomplete.",
            "The exporter config is not substituted for the exact blob. Its config values agree, but its rootfs lists only the first 13 of the exact config's 17 layers.",
            "The record itself reports resolvedDependencies completeness as false.",
        ],
    }
    output = local_path("distribution/ffmpeg/build-state")
    output.mkdir(parents=True, exist_ok=True)
    (output / "dependencies.Dockerfile").write_bytes(dockerfile)
    local_path("test-results/ffmpeg-build-state.json").write_text(
        json.dumps(result, indent=2) + "\n", "utf-8")
    print(json.dumps({k: result[k] for k in (
        "passed", "releaseCleared", "recordBlobCount", "selectedStageCount",
        "selectedArchiveCount", "unselectedArchiveCount", "cachedSteps", "totalSteps")}, indent=2))


if __name__ == "__main__":
    verify()
