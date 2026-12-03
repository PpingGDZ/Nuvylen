"""Bind the selected FFmpeg build scope to retained sources and binary imports.

This inventories a conservative source superset. It does not infer that every
selected build stage, pkg-config package or notice is part of the linked result.
No downloaded program, recipe, hook or build script is executed.
"""
import hashlib
import json
from pathlib import Path, PurePosixPath
import struct

ROOT = Path(__file__).resolve().parent.parent


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def file_hash(file):
    digest = hashlib.sha256()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024**2), b""):
            digest.update(chunk)
    return digest.hexdigest()


def checked_path(relative):
    parts = PurePosixPath(relative).parts
    if (not parts or relative.startswith("/") or "\\" in relative or
            any(p in {".", ".."} or ":" in p for p in parts)):
        raise ValueError("Invalid review input path.")
    target = ROOT.joinpath(*parts)
    if not target.resolve().is_relative_to(ROOT):
        raise ValueError("Review input escapes the workspace.")
    for parent in (target, *target.parents):
        if parent.is_symlink():
            raise ValueError("Linked review inputs are not supported.")
        if parent == ROOT:
            break
    return target


def pe_imports(data):
    """Read ordinary and delay-load DLL names from an AMD64 PE image."""
    def unpack(fmt, offset):
        if offset < 0 or offset + struct.calcsize(fmt) > len(data):
            raise ValueError("Truncated PE metadata.")
        return struct.unpack_from(fmt, data, offset)

    if data[:2] != b"MZ":
        raise ValueError("Not a PE executable.")
    pe, = unpack("<I", 0x3c)
    if data[pe:pe + 4] != b"PE\0\0":
        raise ValueError("Invalid PE signature.")
    machine, count, _, _, _, opt_size, _ = unpack("<HHIIIHH", pe + 4)
    opt = pe + 24
    magic, = unpack("<H", opt)
    if machine != 0x8664 or magic != 0x20b or not 1 <= count <= 96 or opt_size < 112:
        raise ValueError("Expected an AMD64 PE32+ image.")
    if opt + opt_size + count * 40 > len(data):
        raise ValueError("Truncated PE headers.")
    image_base, = unpack("<Q", opt + 24)
    directory_count, = unpack("<I", opt + 108)
    if directory_count > 16 or 112 + directory_count * 8 > opt_size:
        raise ValueError("Invalid PE data directory count.")
    sections = []
    for index in range(count):
        section = opt + opt_size + index * 40
        virtual_size, rva, raw_size, raw = unpack("<IIII", section + 8)
        if raw_size and raw + raw_size > len(data):
            raise ValueError("Truncated PE section.")
        sections.append((rva, virtual_size, raw_size, raw))

    def offset(rva, size):
        if rva < 1 or size < 1:
            raise ValueError("Invalid PE address.")
        for start, _, raw_size, raw in sections:
            if start <= rva and rva - start + size <= raw_size:
                return raw + rva - start
        raise ValueError("PE address is not backed by section bytes.")

    def dll_name(rva):
        start = offset(rva, 1)
        end = data.find(b"\0", start, min(len(data), start + 261))
        if end < 0:
            raise ValueError("Invalid PE DLL name.")
        offset(rva, end - start + 1)
        name = data[start:end].decode("ascii").lower()
        if (not name.endswith(".dll") or
                any(c not in "abcdefghijklmnopqrstuvwxyz0123456789._-" for c in name)):
            raise ValueError("Unexpected PE DLL name.")
        return name

    result = {"ordinary": set(), "delay": set()}
    for directory, size, kind in [(1, 20, "ordinary"), (13, 32, "delay")]:
        if directory >= directory_count:
            continue
        rva, length = unpack("<II", opt + 112 + directory * 8)
        if not rva and not length:
            continue
        if not rva or not size <= length <= 1024**2:
            raise ValueError("Invalid PE import directory.")
        for index in range(min(length // size, 4096)):
            descriptor = offset(rva + index * size, size)
            fields = unpack("<" + "I" * (size // 4), descriptor)
            if not any(fields):
                break
            if kind == "ordinary":
                name_rva = fields[3]
            else:
                if fields[0] not in (0, 1):
                    raise ValueError("Unexpected delay-load attributes.")
                name_rva = fields[1] if fields[0] else fields[1] - image_base
            result[kind].add(dll_name(name_rva))
        else:
            raise ValueError("Unterminated PE import directory.")
    return {key: sorted(value) for key, value in result.items()}


def verify():
    inputs = {}

    def read_json(relative):
        data = checked_path(relative).read_bytes()
        inputs[relative] = sha256(data)
        return json.loads(data)

    source = read_json("licenses/source-manifest.json")
    catalog = read_json("electron/component-catalog.json")
    cache = read_json("test-results/ffmpeg-source-cache.json")
    review = read_json("test-results/ffmpeg-source-review.json")
    build = read_json("test-results/ffmpeg-build-state.json")
    libraries = read_json("test-results/ffmpeg-build-cache.json")
    upstream = source["upstreamBuild"]
    expected_cache = upstream["sourceCache"]["sha256"]
    for report, field in [(cache, "artifactSha256"), (review, "artifactSha256"),
                          (build, "sourceCacheSha256"), (libraries, "sourceCacheSha256")]:
        if not report.get("passed") or report[field] != expected_cache:
            raise ValueError("Unmatched source/build evidence.")
    if (build["recipeCommit"] != upstream["recipeCommit"] or
            build["buildRecordSha256"] != upstream["dependencyBuildRecord"]["sha256"] or
            libraries["buildRecordSha256"] != build["buildRecordSha256"]):
        raise ValueError("Build identity differs.")
    archive_by_name = {item["name"]: item for item in cache["archives"]}
    projects = {item["stage"]: item for item in review["projects"]}
    stages, archives = [], {}
    flags = set()
    for stage in build["stages"]:
        recipe = "distribution/ffmpeg/build-recipes/" + stage["script"]
        recipe_data = checked_path(recipe).read_bytes()
        if sha256(recipe_data) != stage["recipeSha256"]:
            raise ValueError("Selected build recipe changed.")
        inputs[recipe] = sha256(recipe_data)
        archive = stage.get("sourceArchive")
        if archive is None:
            # A generated dependency stage may have no source mount.
            if stage["stage"] in projects:
                raise ValueError("A cached source project has no selected mount.")
            stages.append({"stage": stage["stage"], "sourceArchive": None})
            continue
        retained = archive_by_name[archive["name"]]
        if retained["sha256"] != archive["sha256"] or retained["bytes"] != archive["bytes"]:
            raise ValueError("Selected source mount differs from the inventory.")
        file = checked_path(retained["file"])
        if archive["name"] not in archives:
            if file.stat().st_size != archive["bytes"] or file_hash(file) != archive["sha256"]:
                raise ValueError("Selected source archive changed.")
            archives[archive["name"]] = archive
        project = projects[stage["stage"]]
        notices = []
        for notice in project["licenseCandidates"]:
            notice_file = checked_path(notice["file"])
            data = notice_file.read_bytes()
            if len(data) != notice["bytes"] or sha256(data) != notice["sha256"]:
                raise ValueError("Selected notice changed.")
            notices.append({key: notice[key] for key in
                            ("sourcePath", "bytes", "sha256", "scope")})
        matched = project["matchingEnabledFlags"]
        flags.update(matched)
        stages.append({
            "stage": stage["stage"], "recipe": stage["script"],
            "recipeSha256": stage["recipeSha256"], "sourceArchive": archive,
            "matchingEnabledFlags": matched, "noticeCandidates": notices,
            "licenseChoiceReview": "pending",
        })
    expected_flags = set(review["enabledFlags"]) - set(review["unmappedEnabledFlags"])
    if flags != expected_flags:
        raise ValueError("Selected source scope does not cover the reviewed enabled flags.")
    # Recheck retained metadata; its dependency fields are review evidence,
    # never substituted for a linker map.
    for item in libraries["installedLibraries"]["pkgconfigFiles"]:
        data = checked_path("distribution/ffmpeg/" + item["file"]).read_bytes()
        if len(data) != item["bytes"] or sha256(data) != item["sha256"]:
            raise ValueError("Installed-library metadata changed.")
    binaries = []
    supplied = {item["name"].lower() for item in catalog["files"]}
    for item in catalog["files"]:
        if item["name"] == "N_m3u8DL-RE.exe":
            continue
        data = checked_path("resources/engines/" + item["name"]).read_bytes()
        if len(data) != item["size"] or sha256(data) != item["sha256"]:
            raise ValueError("Current media component differs from its trusted catalog.")
        imports = pe_imports(data)
        names = sorted(set(imports["ordinary"] + imports["delay"]))
        binaries.append({
            "file": item["name"], "sha256": item["sha256"], "imports": imports,
            "suppliedDllImports": [name for name in names if name in supplied],
            "otherDllImports": [name for name in names if name not in supplied],
        })
    if not any(item["sha256"] == review["ffmpegSha256"] for item in binaries):
        raise ValueError("Reviewed FFmpeg executable differs from current components.")
    result = {
        "schemaVersion": 1, "passed": True, "releaseCleared": False,
        "scope": "selected-build-source-superset-and-PE-imports-not-final-link-graph",
        "runId": upstream["runId"], "recipeCommit": upstream["recipeCommit"],
        "sourceCacheSha256": expected_cache, "inputSha256": inputs,
        "selectedStageCount": len(stages), "selectedSourceArchiveCount": len(archives),
        "selectedSourceArchiveBytes": sum(item["bytes"] for item in archives.values()),
        "matchedEnabledFlags": sorted(flags), "stages": stages, "binaries": binaries,
        "installedPkgconfigFilesChecked": len(libraries["installedLibraries"]["pkgconfigFiles"]),
        "limitations": [
            "Selected build stages and notices are a conservative superset, not proof of final static linkage.",
            "DLL imports do not enumerate statically linked or runtime-loaded components.",
            "Other DLL imports are reported by name; they are not automatically classified as Windows system libraries.",
            "Notice presence does not decide per-file license alternatives, patent rights or redistribution clearance.",
            "Previously recorded final-lockfile, generated-source and toolchain questions remain open.",
        ],
    }
    output = json.dumps(result, indent=2) + "\n"
    checked_path("test-results/ffmpeg-selected-scope.json").write_text(output, "utf-8")
    checked_path("distribution/ffmpeg/SELECTED_SCOPE.json").write_text(output, "utf-8")
    print(json.dumps({key: result[key] for key in
                      ("passed", "releaseCleared", "selectedStageCount",
                       "selectedSourceArchiveCount", "selectedSourceArchiveBytes",
                       "installedPkgconfigFilesChecked")}, indent=2))


if __name__ == "__main__":
    verify()
