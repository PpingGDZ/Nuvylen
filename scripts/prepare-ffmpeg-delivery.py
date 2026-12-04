"""Prepare local FFmpeg source-delivery assets and binary notices.

No upstream scripts are executed, application binaries changed, or files
uploaded. A source superset is used instead of claiming an exact link map.
"""
import argparse
from collections import Counter
import hashlib
import importlib.util
import io
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent
EVIDENCE = ROOT / "distribution/ffmpeg"
SOURCES = ROOT / ".runtime/third-party-sources"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_json(path):
    return json.loads(path.read_text("utf-8"))


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", "utf-8")


def checked_relative(name):
    if (not name or "\\" in name or name.startswith("/") or
            any(p in {"", ".", ".."} or ":" in p
                for p in name.split("/"))):
        raise ValueError("Unsafe delivery path.")
    return name


def checked_file(base, name, size=None, sha256=None):
    result = base / checked_relative(name)
    if not result.resolve().is_relative_to(base.resolve()):
        raise ValueError("Delivery file escapes its source root.")
    current = result
    while current != base:
        if current.is_symlink():
            raise ValueError("Linked delivery inputs are not supported.")
        current = current.parent
    if not result.is_file():
        raise ValueError(f"Missing delivery input: {name}")
    if size is not None and result.stat().st_size != size:
        raise ValueError(f"Changed delivery input size: {name}")
    if sha256 is not None:
        with result.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != sha256:
                raise ValueError(f"Changed delivery input: {name}")
    return result


def retain(relative, data, source):
    target = EVIDENCE / checked_relative(relative)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return {"file": relative, "bytes": len(data), "sha256": digest(data),
            "source": source}


def cached_members(archive):
    """Stream cache data without extracting paths, links or Git metadata."""
    total = count = 0
    with tarfile.open(archive, "r|xz") as tar:
        for member in tar:
            name = member.name.removeprefix("./")
            if member.isdir() and name in {"", "."}:
                continue
            checked_relative(name.rstrip("/"))
            count += 1
            if count > 500000 or member.size > 256 * 1024**2:
                raise ValueError("Oversize cache archive.")
            total += member.size
            if total > 12 * 1024**3:
                raise ValueError("Oversize cache archive contents.")
            if member.isfile() and "/.git/" not in "/" + name:
                yield name, member, tar


def collect_extra_notices(scope, inputs):
    spec = importlib.util.spec_from_file_location(
        "notice_bindings", ROOT / "scripts/verify-ffmpeg-rust-notices.py")
    bindings = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bindings)
    report = {"schemaVersion": 1, "passed": True, "releaseCleared": False,
              "scope": "supplemental-source-notices-and-static-module-review",
              "sources": inputs["upstreamSources"], "notices": [],
              "packageBindings": [], "moduleReview": {}}
    upstream = {}
    for key, pin in inputs["upstreamSources"].items():
        archive = checked_file(SOURCES, pin["file"], pin["size"], pin["sha256"])
        upstream[key] = bindings.read_archive(archive.read_bytes())
    selected = {s["stage"]: s for s in scope["stages"]}
    for name in ["10-glib", "50-ffnvcodec"]:
        record = selected[name]["sourceArchive"]
        archive = checked_file(SOURCES / "cache-44902425207/archives",
                               record["name"], record["bytes"], record["sha256"])
        for member_name, member, tar in cached_members(archive):
            wanted = (name == "10-glib" and
                      ("/LICENSES/" in "/" + member_name or
                       member_name.endswith("proxy-libintl-0.5/COPYING") or
                       member_name == "glib/glib.h"))
            wanted |= name == "50-ffnvcodec" and member_name.endswith(".h")
            if not wanted:
                continue
            if member.size > 1024**2:
                raise ValueError("Oversize notice source.")
            data = tar.extractfile(member).read()
            # Preserve complete copyright/permission blocks from headers.
            if member_name.endswith(".h"):
                end = data.find(b"*/")
                if not data.lstrip().startswith(b"/*") or end < 0:
                    raise ValueError("Unexpected header notice.")
                data = data[:end + 2] + b"\n"
            report["notices"].append(retain(
                f"supplemental-notices/{name}/{member_name}.txt", data,
                {"archiveSha256": record["sha256"], "path": member_name}))

    # Resolve the only formerly uncertain submodule by inspecting every CMake
    # input, rather than interpreting a missing worktree as a missing library.
    record = selected["50-libjxl"]["sourceArchive"]
    archive = checked_file(SOURCES / "cache-44902425207/archives",
                           record["name"], record["bytes"], record["sha256"])
    cmake, references = [], []
    for name, member, tar in cached_members(archive):
        if name.endswith((".cmake", "CMakeLists.txt", ".sh", ".gitmodules")):
            data = tar.extractfile(member).read()
            cmake.append({"file": name, "bytes": len(data), "sha256": digest(data)})
            if b"libjpeg-turbo" in data:
                references.append(name)
    if any(n.endswith((".cmake", "CMakeLists.txt")) for n in references):
        raise ValueError("JPEG XL CMake submodule scope changed; review required.")
    if sorted(references) != [".gitmodules", "deps.sh", "tools/scripts/install_deps.sh"]:
        raise ValueError("JPEG XL supporting source references changed.")
    report["moduleReview"] = {
        "stage": "50-libjxl", "archiveSha256": record["sha256"],
        "cmakeAndPreparationInputs": cmake, "references": references,
        "conclusion": "libjpeg-turbo is not a selected CMake input; the pinned "
        "recipe initializes highway only and invokes neither deps.sh nor "
        "tools/scripts/install_deps.sh. Documentation/CI packages do not "
        "establish a linked dependency."}

    project = read_json(ROOT / "test-results/ffmpeg-rust-vendor.json")["projects"][1]
    svg = selected["99-librsvg"]
    missing = {p["directory"]: p for p in project["vendorCrates"]
               if not any("/vendor/" + p["directory"] + "/" in n["sourcePath"]
                          for n in svg["noticeCandidates"])}
    packages = {key: {} for key in missing}
    record = svg["sourceArchive"]
    archive = checked_file(SOURCES / "cache-44902425207/archives",
                           record["name"], record["bytes"], record["sha256"])
    for name, member, tar in cached_members(archive):
        parts = name.split("/")
        if len(parts) > 2 and parts[0] == "vendor" and parts[1] in packages:
            packages[parts[1]]["/".join(parts[2:])] = tar.extractfile(member).read()
    specs = {
        # These four old packages declare MIT and their author in Cargo.toml,
        # but upstream never supplied a separate license file. Preserve the
        # actual declaration, accompanied by a clearly labeled SPDX template.
        "block-0.1.6": ("block", "", ["Cargo.toml"]),
        "objc_id-0.1.1": ("objc_id", "", ["Cargo.toml"]),
        "malloc_buf-0.0.6": ("malloc_buf", "", ["Cargo.toml"]),
        "objc-foundation-0.1.1": ("objc-foundation", "", ["Cargo.toml"]),
        "r-efi-6.0.0": ("r-efi", "", ["AUTHORS"]),
        "mutants-0.0.4": ("mutants", "mutants_attrs/", ["LICENSE"]),
        "selectors-0.40.0": ("selectors", "selectors/", ["selectors/lib.rs"]),
    }
    old_report = read_json(ROOT / "test-results/ffmpeg-rust-notices.json")
    previous = {p["package"]: p for p in old_report["packages"]}
    for key in sorted(packages):
        package = dict(packages[key])
        package.pop(".cargo-checksum.json", None)
        if key not in specs:
            old = previous.get(key)
            if not old:
                raise ValueError(f"Unreviewed vendor notice: {key}")
            # Bind same package versions to the already verified original
            # registry sources, including every distributed implementation file.
            original = old["matchedFiles"]
            for f in original:
                if digest(package[f["file"]]) != f["sha256"]:
                    raise ValueError("Vendor package differs from registry notice binding.")
            notices = []
            for n in old["noticeCandidates"]:
                p = checked_file(EVIDENCE, n["file"], n["bytes"], n["sha256"])
                notices.append({"file": n["file"], "bytes": n["bytes"],
                                "sha256": n["sha256"]})
            report["packageBindings"].append(
                {"package": key, "basis": "byte-matched-registry-binding",
                 "matchedFiles": len(original), "notices": notices})
            continue
        source_key, prefix, names = specs[key]
        source = upstream[source_key]
        matched, excluded = bindings.compare_package(package, source, prefix)
        vcs = json.loads(package[".cargo_vcs_info.json"]) if ".cargo_vcs_info.json" in package else None
        if vcs and vcs["git"]["sha1"] != inputs["upstreamSources"][source_key]["commit"]:
            raise ValueError("Vendor source commit differs from notice source.")
        notices = []
        for name in names:
            # Some workspace notices live at the repository root.
            notice_path = name if name in source else prefix + name
            if notice_path not in source:
                raise ValueError(f"Upstream notice not found: {key}/{name}")
            data = source[notice_path]
            if notice_path.endswith(".rs"):
                data = data[:data.index(b"*/") + 2] + b"\n"
            notices.append(retain(f"supplemental-notices/rust-vendor/{key}/{name}.txt",
                                  data, {"source": source_key, "path": notice_path}))
        standard = ("MIT" if source_key in {"block", "objc_id", "malloc_buf",
                                            "objc-foundation"} else
                    "MPL-2.0" if source_key == "selectors" else None)
        if standard:
            pin = next(p for p in inputs["officialLicenseTexts"]
                       if p["file"].endswith("/" + standard + ".txt"))
            checked_file(EVIDENCE, pin["file"], pin["bytes"], pin["sha256"])
            notices.append({**pin, "role": "standard-license-text-not-an-"
                            "upstream-copyright-notice"})
        report["packageBindings"].append(
            {"package": key, "basis": "byte-matched-fixed-upstream",
             "source": source_key, "matchedFiles": len(matched),
             "matchedSource": matched, "packagingMetadata": excluded,
             "notices": notices})
    for pin in inputs["officialLicenseTexts"]:
        checked_file(EVIDENCE, pin["file"], pin["bytes"], pin["sha256"])
    report["officialLicenseTexts"] = inputs["officialLicenseTexts"]
    write_json(EVIDENCE / "SUPPLEMENTAL_NOTICES.json", report)
    return report


# Explicit review choices for this fixed build, not an automatic license guess
# from a filename. Per-file exceptions and all original texts are retained.
LICENSE_SELECTIONS = """
10-mingw|ZPL-2.1 AND BSD-family AND public-domain; per-file runtime exceptions
10-mingw-std-threads|BSD-2-Clause
50-amf|MIT
45-brotli|MIT
50-chromaprint|LGPL-2.1; own MIT code and embedded FFmpeg notices retained
50-dav1d|BSD-2-Clause
50-ffnvcodec|MIT (header-specific NVIDIA grants)
25-fribidi|LGPL-2.1
50-gme|LGPL-2.1
25-gmp|LGPL-3.0-or-later (selected instead of GPL alternative)
50-kvazaar|BSD-3-Clause
50-lcevcdec|BSD-3-Clause-Clear; COPYING retained; no patent grant
45-lcms2|MIT
45-libffi|MIT (runtime); build-tool licenses retained separately
20-libiconv|LGPL-2.1 (libraries); GPL/gnulib tool notices retained separately
25-libogg|BSD-3-Clause
50-libopus|BSD-3-Clause; IPR/patent texts retained
40-mbedtls|Apache-2.0 (selected instead of GPL alternative)
50-librist|BSD-2-Clause
45-libsamplerate|BSD-2-Clause
45-libudfread|LGPL-2.1
45-libunibreak|Zlib
50-libvpx|BSD-3-Clause; PATENTS retained
50-libwebp|BSD-3-Clause; PATENTS retained
50-libzmq|MPL-2.0
96-lv2|ISC; per-file extension licenses retained
96-serd|ISC
96-zix|ISC
97-sord|ISC
98-sratom|ISC
99-lilv|ISC
50-onevpl|MIT
50-openal|LGPL-2.0; pffft/GSL/fmt/other included source notices retained
50-openapv|BSD-3-Clause
45-opencl|Apache-2.0
50-opencore-amr|Apache-2.0
50-openh264|BSD-2-Clause; no claim of patent coverage from source build
50-openjpeg|BSD-2-Clause
45-pcre2|BSD-3-Clause WITH PCRE2-exception
45-pixman|MIT-family; original per-file notices retained
50-rav1e|BSD-2-Clause; PATENTS and registry package licenses retained
50-snappy|BSD-3-Clause; test-data licenses retained separately
50-soxr|LGPL-2.1-or-later; pffft notice retained
50-svtav1|BSD-3-Clause-Clear; LICENSE-BSD2 and PATENTS retained
50-twolame|LGPL-2.1
50-uavs3d|BSD-3-Clause
50-libva|MIT
50-vapoursynth|LGPL-2.1
45-vmaf|BSD-2-Clause-Patent
40-vulkan-headers|Apache-2.0; MIT-only exceptions retained
45-vulkan-loader|Apache-2.0
50-shaderc|Apache-2.0; glslang BSD-family and SPIRV-Tools notices retained
55-spirv-cross|Apache-2.0
60-spirv-headers|MIT
50-vvenc|BSD-3-Clause-Clear; no patent grant
45-xxhash|BSD-2-Clause (library); GPL CLI source notices retained separately
50-zimg|WTFPL; graphengine license retained
20-zlib|Zlib
50-aom|BSD-3-Clause; PATENTS retained
50-libjxl|BSD-3-Clause; PATENTS and initialized Highway notices retained
50-libmp3lame|LGPL-2.0; prepared-source delta retained
50-libplacebo|LGPL-2.1; demo licenses retained separately
25-libpng|libpng-2.0
50-libtheora|BSD-3-Clause; patent declaration retained
45-libvorbis|BSD-3-Clause
25-libxml2|MIT
25-openssl|Apache-2.0; auxiliary source notices retained separately
50-sdl|Zlib; included third-party notices retained
25-xz|0BSD (liblzma); tool/build-source notices retained separately
25-freetype|FTL (selected instead of GPL alternative)
35-fontconfig|MIT-family; original notices retained
45-harfbuzz|MIT-family; original notices retained
50-freetype|FTL (selected instead of GPL alternative)
50-libaribb24|LGPL-3.0
50-libssh|LGPL-2.1
50-openmpt|BSD-3-Clause; per-file notices retained
50-srt|MPL-2.0
50-libaribcaption|MIT
50-libass|ISC
50-libbluray|LGPL-2.1
10-glib|LGPL-2.1; REUSE per-file texts and proxy-libintl notices retained
20-cairo|LGPL-2.1 (selected instead of MPL-1.1 alternative)
30-pango|LGPL-2.0; per-file notices retained
99-librsvg|LGPL-2.1; vendor package licenses retained
"""
RECIPE_ONLY = {"15-base", "50-schannel", "99-finalize", "99-enable", "55-rustdedup"}


def select_rust_license(expression):
    normalized = expression.replace(" / ", " OR ").replace("/", " OR ")
    choices = {
        "MIT": "MIT", "Apache-2.0": "Apache-2.0", "ISC": "ISC",
        "Zlib": "Zlib", "Unicode-3.0": "Unicode-3.0", "MPL-2.0": "MPL-2.0",
        "BSD-2-Clause": "BSD-2-Clause", "BSD-3-Clause": "BSD-3-Clause",
        "Apache-2.0 WITH LLVM-exception": "Apache-2.0 WITH LLVM-exception",
        "(MIT OR Apache-2.0) AND NCSA": "MIT AND NCSA",
        "(MIT OR Apache-2.0) AND Unicode-3.0": "MIT AND Unicode-3.0",
        "(Apache-2.0 OR MIT) AND BSD-3-Clause": "MIT AND BSD-3-Clause",
    }
    if normalized in choices:
        return choices[normalized]
    # Alternatives without AND/parentheses cannot drop simultaneous obligations.
    if " AND " not in normalized and "(" not in normalized:
        options = normalized.split(" OR ")
        if all(o in {"MIT", "Apache-2.0", "Unlicense", "0BSD", "Zlib",
                     "LGPL-2.1-or-later", "BSD-2-Clause", "BSD-3-Clause",
                     "BSL-1.0", "Apache-2.0 WITH LLVM-exception"} for o in options):
            for chosen in ["MIT", "0BSD", "BSD-2-Clause", "BSD-3-Clause",
                           "Apache-2.0", "BSL-1.0", "Zlib"]:
                if chosen in options:
                    return chosen
    raise ValueError(f"Unreviewed Rust license expression: {expression}")


def prepare_review(scope, extra):
    choices = dict(line.split("|", 1) for line in LICENSE_SELECTIONS.strip().splitlines())
    stages = []
    for s in scope["stages"]:
        name = s["stage"]
        if name not in choices and name not in RECIPE_ONLY:
            raise ValueError(f"Unreviewed stage: {name}")
        recipe = s.get("recipe", {
            "99-finalize": "scripts.d/50-vaapi/99-finalize.sh",
            "99-enable": "scripts.d/47-vulkan/99-enable.sh",
        }.get(name, f"scripts.d/{name}.sh"))
        recipe_path = checked_file(EVIDENCE / "build-recipes", recipe)
        recipe_sha = digest(recipe_path.read_bytes())
        if s.get("recipeSha256", recipe_sha) != recipe_sha:
            raise ValueError("Selected recipe changed.")
        stages.append({
            "stage": name, "licenseSelection": choices.get(name, "recipe-only"),
            "recipe": recipe, "recipeSha256": recipe_sha,
            "sourceArchive": s.get("sourceArchive"),
            "scope": "conservative-selected-build-source-superset",
            "noticeReferences": [
                "notice-candidates/" + name + "/" +
                n["sourcePath"].removeprefix("./") for n in s.get("noticeCandidates", [])],
        })
    if set(choices) | RECIPE_ONLY != {s["stage"] for s in stages}:
        raise ValueError("License selection table and selected stages differ.")
    cache = read_json(ROOT / "test-results/ffmpeg-build-cache.json")
    svg = read_json(ROOT / "test-results/ffmpeg-rust-vendor.json")["projects"][1]
    runtime = read_json(ROOT / "test-results/ffmpeg-rust-runtime.json")
    rust = []
    for group, packages in [
            ("rav1e-registry-source-superset", cache["rav1e"]["registryCrates"]),
            ("librsvg-vendor-source-superset", svg["vendorCrates"]),
            ("rust-standard-library-source-superset", runtime["vendoredSourcePackages"])]:
        for package in packages:
            expression = package.get("declaredLicense", package.get("license"))
            rust.append({"group": group, "name": package["name"],
                         "version": package["version"], "declaredLicense": expression,
                         "selectedLicense": select_rust_license(expression)})
    review = {
        "schemaVersion": 1, "reviewedAt": "2026-12-03", "passed": True,
        "releaseCleared": False,
        "reviewScope": "corresponding-source-delivery-and-license-choice-review",
        "method": "Supply all selected prepared source archives, original recovered "
        "registry archives, standard-library source, fixed supplemental sources, "
        "recipes, patches and full notices. Do not claim every supplied package "
        "is linked, or require a missing exact link map to use this source superset.",
        "ffmpegLicense": "LGPL-3.0-or-later", "applicationLicense": "MIT",
        "stages": stages, "rustPackages": rust,
        "runtimeException": {
            "license": "GPL-3.0-or-later WITH GCC-exception-3.1",
            "scope": "Exception-covered GCC runtime Target Code produced by an "
            "Eligible Compilation Process, not arbitrary GPL libraries or GCC itself.",
            "basis": "Retained GCC/MinGW recipe, GCC compiler identifiers in the "
            "binaries and original final link commands; no non-GPL-compatible GCC "
            "intermediate-code optimizer is declared in the selected scripts.",
            "texts": [p["file"] for p in extra["officialLicenseTexts"]
                      if "/gcc-runtime/" in p["file"]],
        },
        "conditions": [
            "Publish every source-delivery asset with the component release and "
            "provide an explicit same-release source link beside binary downloads.",
            "Keep the full binary notices with both app distributions and the "
            "component recovery download, not only in developer audit files.",
            "Preserve LGPL modification/relinking rights. No terms prohibit "
            "reverse engineering for debugging modifications to these libraries.",
            "Retain MPL source under MPL and permissive copyright/patent notices. "
            "The application's MIT license does not replace third-party licenses.",
            "FTL acknowledgement is included in the binary notice introduction.",
        ],
        "limitations": [
            "Original final rav1e Cargo.lock is absent; the recovered original "
            "275-crate source registry is supplied instead. No reconstructed "
            "lockfile is presented as an original build record.",
            "No bit-identical rebuild or complete original toolchain image is claimed.",
            "Four old Objective-C packages declare MIT/authorship but supply no "
            "standalone text upstream; preserve those exact declarations together "
            "with a clearly identified standard MIT template. Do not invent dates "
            "or label that template as an original upstream notice.",
            "Copyright license review does not establish a patent license for every "
            "codec, name/trademark clearance or legality of a user's downloaded content.",
            "Public availability and final binary packaging are later release checks.",
        ],
    }
    write_json(EVIDENCE / "LICENSE_REVIEW.json", review)
    return review


def prepare_binary_notices(review, extra):
    dirs = ["notice-candidates", "additional-source-notices",
            "rav1e-registry-notices", "rust-upstream-notices",
            "rust-runtime-source-notices", "supplemental-notices",
            "build-state/installed-notices"]
    records, by_hash = [], {}
    selected = {s["stage"] for s in review["stages"]}
    encodings = {
        "notice-candidates/45-lcms2/AUTHORS": "iso-8859-1",
        "notice-candidates/50-rav1e/PATENTS": "windows-1252",
    }
    for directory in dirs:
        base = EVIDENCE / directory
        if not base.exists():
            continue
        for p in sorted(base.rglob("*")):
            if p.is_dir():
                continue
            relative = p.relative_to(EVIDENCE).as_posix()
            if directory == "notice-candidates" and p.relative_to(base).parts[0] not in selected:
                continue
            checked_file(EVIDENCE, relative)
            data = p.read_bytes()
            if len(data) > 2 * 1024**2 or b"\x00" in data:
                raise ValueError("Unexpected binary or oversize license material.")
            encoding = encodings.get(relative, "utf-8")
            displayed = data.decode(encoding).encode("utf-8")
            sha = digest(data)
            records.append({"file": relative, "bytes": len(data), "sha256": sha,
                            "originalEncoding": encoding,
                            "displayedUtf8Sha256": digest(displayed)})
            by_hash.setdefault(sha, {"data": displayed, "files": []})["files"].append(relative)
    header = """Nuvylen — FFmpeg component third-party notices

FFmpeg n9.0.2-61-gd59078794d-20261121, LGPL v3 or later.
Nuvylen's own code is MIT; third-party licenses remain independently applicable.
Source delivery: the FFmpeg source assets accompanying this component release
in https://github.com/PpingGDZ/Nuvylen-components/releases (see SOURCE_ACCESS.md).
No public release or source availability is asserted by this local preparation.

FreeType acknowledgement:
Portions of this software are copyright © The FreeType Project
(https://freetype.org/). All rights reserved.

The following texts are a conservative source/build notice collection.
They include development, test and other-target packages; inclusion is not a
claim that every listed license applies to the entire application or binary.
Full original source and per-file grants prevail over this index.
For alternative licenses, see LICENSE_SELECTIONS.json. Simultaneous AND grants
remain simultaneous. Patent notices and no-patent-grant statements are retained.
Standard SPDX templates are identified separately from upstream declarations.

"""
    pieces = [header.encode("utf-8")]
    for sha, group in sorted(by_hash.items()):
        title = "\n\n" + "=" * 72 + "\n"
        title += "\n".join(group["files"]) + "\nSHA256: " + sha + "\n\n"
        pieces.extend([title.encode("utf-8"), group["data"]])
    destination = ROOT / "licenses/ffmpeg-dependencies"
    destination.mkdir(exist_ok=True)
    data = b"".join(pieces)
    (destination / "THIRD_PARTY_NOTICES.txt").write_bytes(data)
    shutil.copyfile(EVIDENCE / "SOURCE_ACCESS.md", destination / "SOURCE_ACCESS.md")
    write_json(destination / "NOTICE_INDEX.json",
               {"schemaVersion": 1, "scope": "conservative-source-build-notices",
                "entries": records, "uniqueTexts": len(by_hash),
                "noticeFileSha256": digest(data)})
    write_json(destination / "LICENSE_SELECTIONS.json", review)
    return {"entries": len(records), "uniqueTexts": len(by_hash), "bytes": len(data),
            "sha256": digest(data)}


def partition_inputs(records, limit=700 * 1024**2):
    """Independent ordinary ZIPs; no proprietary multipart extraction required."""
    groups, current, size = [], [], 0
    seen = set()
    for record in sorted(records, key=lambda r: r["file"]):
        checked_relative(record["file"])
        folded = record["file"].casefold()
        if folded in seen or record["bytes"] < 0 or record["bytes"] > limit:
            raise ValueError("Duplicate, ambiguous or oversize delivery entry.")
        seen.add(folded)
        if current and size + record["bytes"] > limit:
            groups.append(current)
            current, size = [], 0
        current.append(record)
        size += record["bytes"]
    if current:
        groups.append(current)
    return groups


def add_zip_file(archive, source, name):
    checked_relative(name)
    info = zipfile.ZipInfo(name, date_time=(2026, 12, 3, 0, 0, 0))
    info.create_system = 3
    info.external_attr = 0o100644 << 16
    info.compress_type = zipfile.ZIP_STORED
    with source.open("rb") as src, archive.open(info, "w", force_zip64=True) as dst:
        shutil.copyfileobj(src, dst, 1024**2)


def verify_zip(path, records):
    expected = {r["file"]: r for r in records}
    with zipfile.ZipFile(path) as archive:
        if sorted(archive.namelist()) != sorted(expected):
            raise ValueError("ZIP inventory does not match its delivery plan.")
        for item in archive.infolist():
            checked_relative(item.filename)
            record = expected[item.filename]
            if item.file_size != record["bytes"]:
                raise ValueError("ZIP member size differs.")
            with archive.open(item) as stream:
                if hashlib.file_digest(stream, "sha256").hexdigest() != record["sha256"]:
                    raise ValueError("ZIP member hash differs.")


def package_delivery(scope, review, notices):
    manifest = read_json(ROOT / "licenses/source-manifest.json")
    inputs = read_json(EVIDENCE / "RELEASE_NOTICE_INPUTS.json")
    output = ROOT / "release/ffmpeg-source-44902425207"
    output.mkdir(exist_ok=True)
    records, originals = [], {}

    def add(target, source, size, sha):
        checked_relative(target)
        if target in originals:
            if originals[target] != source:
                raise ValueError("Ambiguous source delivery input.")
            return
        checked_file(source.parent, source.name, size, sha)
        records.append({"file": target, "bytes": size, "sha256": sha})
        originals[target] = source

    for stage in scope["stages"]:
        pin = stage.get("sourceArchive")
        if pin:
            add("source-cache/" + pin["name"],
                SOURCES / "cache-44902425207/archives" / pin["name"],
                pin["bytes"], pin["sha256"])
    for pin in manifest["archives"]:
        add("upstream/" + pin["file"], SOURCES / pin["file"],
            pin["size"], pin["sha256"])
    for collection in [manifest["supplementalRustNoticeSources"],
                       inputs["upstreamSources"]]:
        for pin in collection.values():
            add("upstream/" + pin["file"], SOURCES / pin["file"],
                pin["size"], pin["sha256"])
    pin = manifest["supplementalRustRuntimeSources"]["source"]
    add("upstream/" + pin["file"], SOURCES / pin["file"], pin["size"], pin["sha256"])

    cache = read_json(ROOT / "test-results/ffmpeg-build-cache.json")
    registry = {p["registryArchiveMember"]: p for p in cache["rav1e"]["registryCrates"]}
    layer_pin = manifest["upstreamBuild"]["dependencyBuildRecord"]["supplementalBlobs"]["rav1eLayer"]
    layer = checked_file(SOURCES, layer_pin["file"], layer_pin["size"], layer_pin["sha256"])
    # Small original crate archives are recovered once. Never ship the binary
    # layer or recreate an untrusted path from a tar member name.
    recovered = SOURCES / "delivery-registry"
    recovered.mkdir(exist_ok=True)
    found = set()
    with tarfile.open(layer, "r|gz") as archive:
        for member in archive:
            pin = registry.get(member.name)
            if pin is None:
                continue
            if (member.name in found or not member.isfile() or
                    member.size != pin["bytes"] or member.size > 64 * 1024**2):
                raise ValueError("Invalid original registry archive.")
            data = archive.extractfile(member).read()
            if digest(data) != pin["sha256"]:
                raise ValueError("Original registry archive changed.")
            name = f"{pin['name']}-{pin['version']}.crate"
            target = recovered / checked_relative(name)
            if not target.exists() or digest(target.read_bytes()) != pin["sha256"]:
                target.write_bytes(data)
            add("rav1e-registry/" + name, target, pin["bytes"], pin["sha256"])
            found.add(member.name)
    if found != registry.keys():
        raise ValueError("A registry source archive is missing.")
    assets = []
    for i, group in enumerate(partition_inputs(records), 1):
        name = f"Nuvylen-FFmpeg-source-44902425207-part{i:02d}.zip"
        destination = output / name
        # Reuse an identical, previously verified asset; do not duplicate GBs.
        valid = False
        if destination.is_file():
            try:
                verify_zip(destination, group)
                valid = True
            except (ValueError, zipfile.BadZipFile, OSError):
                pass
        if not valid:
            partial = output / (name + ".partial")
            with zipfile.ZipFile(partial, "w", allowZip64=True) as archive:
                for record in group:
                    add_zip_file(archive, originals[record["file"]], record["file"])
            verify_zip(partial, group)
            partial.replace(destination)
        with destination.open("rb") as stream:
            sha = hashlib.file_digest(stream, "sha256").hexdigest()
        asset = {"file": name, "bytes": destination.stat().st_size, "sha256": sha,
                 "kind": "source-archives", "members": group}
        if asset["bytes"] >= 2 * 1024**3:
            raise ValueError("Source asset exceeds the release asset ceiling.")
        assets.append(asset)

    # Put metadata, notices and source-delivery tools in a separately small ZIP.
    metadata = []
    metadata_sources = {}
    input_hashes = {}
    for base, prefix in [(EVIDENCE, "evidence"),
                         (ROOT / "licenses/ffmpeg-dependencies", "binary-notices")]:
        for p in sorted(base.rglob("*")):
            if not p.is_file():
                continue
            relative = p.relative_to(base).as_posix()
            checked_file(base, relative)
            if p.suffix.lower() in {".exe", ".dll", ".a", ".lib", ".gz", ".xz", ".zip", ".crate", ".log"}:
                # COPYING.LIB is an actual license, not a binary import library.
                if p.name != "COPYING.LIB":
                    raise ValueError("Unexpected binary/archive in source evidence.")
            data = p.read_bytes()
            target = prefix + "/" + relative
            metadata.append({"file": target, "bytes": len(data), "sha256": digest(data)})
            metadata_sources[target] = p
            input_hashes[p.relative_to(ROOT).as_posix()] = digest(data)
    for file in ["scripts/verify-ffmpeg-delivery.py", "distribution/ffmpeg/SOURCE_ACCESS.md",
                 "distribution/ffmpeg/REBUILD.md"]:
        p = checked_file(ROOT, file)
        target = p.name
        data = p.read_bytes()
        metadata.append({"file": target, "bytes": len(data), "sha256": digest(data)})
        metadata_sources[target] = p
        input_hashes[file] = digest(data)
    for file in ["licenses/source-manifest.json", "scripts/prepare-ffmpeg-delivery.py",
                 "electron/component-catalog.json", "resources/engines/manifest.json"]:
        input_hashes[file] = digest(checked_file(ROOT, file).read_bytes())
    metadata_name = "Nuvylen-FFmpeg-source-44902425207-metadata.zip"
    destination = output / metadata_name
    partial = output / (metadata_name + ".partial")
    with zipfile.ZipFile(partial, "w", compression=zipfile.ZIP_DEFLATED,
                         compresslevel=6, allowZip64=True) as archive:
        for record in sorted(metadata, key=lambda r: r["file"]):
            info = zipfile.ZipInfo(record["file"], date_time=(2026, 12, 3, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, metadata_sources[record["file"]].read_bytes())
    verify_zip(partial, metadata)
    partial.replace(destination)
    with destination.open("rb") as stream:
        sha = hashlib.file_digest(stream, "sha256").hexdigest()
    assets.append({"file": metadata_name, "bytes": destination.stat().st_size,
                   "sha256": sha, "kind": "evidence-and-notices", "members": metadata})
    delivery = {
        "schemaVersion": 1, "preparedAt": "2026-12-03", "passed": True,
        "releaseCleared": False, "uploaded": False,
        "scope": "local-source-delivery-preparation",
        "upstreamRunId": 44902425207,
        "ffmpegCommit": "d59078794d80f5256d5def27e10bb5400a13195c",
        "recipeCommit": scope["recipeCommit"],
        "selectedStages": len(scope["stages"]),
        "selectedSourceArchives": scope["selectedSourceArchiveCount"],
        "rav1eRegistryArchives": len(registry), "rustPackageReviews": len(review["rustPackages"]),
        "binaryNotices": notices,
        "sourceArchiveCount": len(records), "sourceArchiveBytes": sum(r["bytes"] for r in records),
        "sourceInventory": sorted(records, key=lambda r: r["file"]),
        "assets": assets,
        "inputSha256": dict(sorted(input_hashes.items())),
        "remainingReleaseConditions": [
            "Upload every listed asset with the component release and verify anonymous "
            "source access before enabling public binary downloads.",
            "Include refreshed notices and source-access instructions in final "
            "installer/portable/component-recovery packages and reverify them.",
            "Complete independent online component/update and clean-Windows acceptance.",
        ],
    }
    write_json(output / "SOURCE_DELIVERY.json", delivery)
    (output / "SHA256SUMS.txt").write_text(
        "".join(f"{a['sha256']}  {a['file']}\n" for a in assets), "utf-8")
    write_json(ROOT / "test-results/ffmpeg-source-delivery.json", delivery)
    print(f"Prepared and read back {len(assets)} source assets; "
          f"{len(records)} source archives; uploaded=false.")
    return delivery


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--notices-only", action="store_true")
    args = parser.parse_args()
    scope = read_json(EVIDENCE / "SELECTED_SCOPE.json")
    result = collect_extra_notices(scope, read_json(EVIDENCE / "RELEASE_NOTICE_INPUTS.json"))
    review = prepare_review(scope, result)
    notices = prepare_binary_notices(review, result)
    if not args.notices_only:
        package_delivery(scope, review, notices)
    print(f"Supplemental notices: {len(result['notices'])}; "
          f"vendor bindings: {len(result['packageBindings'])}; "
          "no upload or application changes.")
