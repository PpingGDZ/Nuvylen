"""Compare cached SVN base metadata and working files without invoking SVN."""
from contextlib import closing
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import sqlite3
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parent.parent


def digest_file(file):
    value = hashlib.sha256()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024**2), b""):
            value.update(chunk)
    return value.hexdigest()


def verify():
    cache = json.loads((ROOT / "test-results/ffmpeg-source-cache.json").read_text("utf-8"))
    manifest = json.loads((ROOT / "licenses/source-manifest.json").read_text("utf-8"))
    if not cache["passed"] or cache["artifactSha256"] != manifest["upstreamBuild"]["sourceCache"]["sha256"]:
        raise ValueError("Verified source cache required.")
    projects = []
    for stage, revision, repository, subtree in [
        ("50-libmp3lame", 7153, "https://svn.code.sf.net/p/lame/svn", "trunk/lame"),
        ("50-xvid", 2204, "https://svn.xvid.org", "trunk/xvidcore"),
    ]:
        archive = next(a for a in cache["archives"] if a["name"].startswith(stage + "_"))
        file = (ROOT / archive["file"]).resolve()
        if not file.is_relative_to(ROOT / ".runtime/third-party-sources") or digest_file(file) != archive["sha256"]:
            raise ValueError("Source archive changed or escapes the cache.")
        hashes = {}
        database = None
        with tarfile.open(file, "r|xz") as tar:
            for item in tar:
                parts = PurePosixPath(item.name).parts
                if item.name.startswith("/") or any(p in {"..", ""} or "\\" in p for p in parts):
                    raise ValueError("Invalid source member.")
                if not item.isfile():
                    continue
                if item.size > 64 * 1024**2:
                    raise ValueError("Source member exceeds verification limit.")
                name = "/".join(parts)
                data = tar.extractfile(item).read()
                if name == ".svn/wc.db":
                    if database is not None:
                        raise ValueError("Duplicate SVN database.")
                    database = data
                elif not name.startswith(".svn/"):
                    if name in hashes:
                        raise ValueError("Duplicate working-tree file.")
                    hashes[name] = (
                        hashlib.sha1(data).hexdigest(),
                        hashlib.sha1(data.replace(b"\r\n", b"\n")).hexdigest(),
                        hashlib.sha1(re.sub(rb"\$Id: [^\r\n$]* \$", b"$Id$", data)).hexdigest(),
                    )
        if database is None:
            raise ValueError("SVN metadata missing.")
        with tempfile.TemporaryDirectory(prefix="Nuvylen-svn-", dir=ROOT / ".runtime") as temporary:
            db = Path(temporary) / "wc.db"
            db.write_bytes(database)
            with closing(sqlite3.connect(db.as_uri() + "?mode=ro&immutable=1", uri=True)) as connection:
                connection.execute("PRAGMA trusted_schema=OFF")
                connection.execute("PRAGMA query_only=ON")
                repositories = connection.execute("SELECT id,root FROM REPOSITORY").fetchall()
                revisions = connection.execute(
                    "SELECT revision,COUNT(*) FROM NODES WHERE op_depth=0 AND presence='normal' GROUP BY revision"
                ).fetchall()
                root_nodes = connection.execute(
                    "SELECT repos_id,repos_path FROM NODES WHERE local_relpath='' AND op_depth=0"
                ).fetchall()
                nodes = connection.execute(
                    "SELECT local_relpath,checksum,properties FROM NODES "
                    "WHERE op_depth=0 AND presence='normal' AND kind='file'"
                ).fetchall()
                local_operations = connection.execute("SELECT COUNT(*) FROM NODES WHERE op_depth<>0").fetchone()[0]
        matched, crlf_only, keyword_only, changed, missing = 0, [], [], [], []
        for name, checksum, properties in nodes:
            if not isinstance(checksum, str) or not re.fullmatch(r"\$sha1\$[a-f0-9]{40}", checksum):
                raise ValueError("Unsupported SVN checksum.")
            expected = checksum.removeprefix("$sha1$")
            current = hashes.get(name)
            if current is None:
                missing.append(name)
            elif current[0] == expected:
                matched += 1
            elif current[1] == expected:
                crlf_only.append(name)
            elif properties == b"(svn:keywords Id)" and current[2] == expected:
                keyword_only.append(name)
            else:
                changed.append(name)
        repository_id = next((row[0] for row in repositories if row[1] == repository), None)
        base_matches = bool(revisions) and all(row[0] == revision for row in revisions)
        source_matches = repository_id is not None and root_nodes == [(repository_id, subtree)]
        projects.append({
            "stage": stage, "archiveSha256": archive["sha256"],
            "repository": repository, "subtree": subtree, "expectedRevision": revision,
            "repositories": [row[1] for row in repositories],
            "baseNodeRevisions": revisions, "baseRevisionMatches": base_matches,
            "sourceLocationMatches": source_matches, "localOperations": local_operations,
            "matchedFiles": matched, "crlfOnlyFiles": crlf_only,
            "idKeywordOnlyFiles": keyword_only,
            "changedTrackedFiles": changed, "missingTrackedFiles": missing,
            "passed": base_matches and source_matches and not local_operations and not changed and not missing,
        })
    result = {
        "completed": True, "passed": all(p["passed"] for p in projects), "releaseCleared": False,
        "artifactSha256": cache["artifactSha256"], "projects": projects,
        "scope": "Cached SVN base revision/location and tracked-file checksums; not independent upstream attestation.",
        "limitations": [
            "Cached metadata is bound to the pinned cache hash, not independently authenticated against the SVN server.",
            "Generated/untracked files, expanded keywords, final build inputs and license obligations are not cleared.",
        ],
    }
    (ROOT / "test-results/ffmpeg-svn-correspondence.json").write_text(
        json.dumps(result, indent=2) + "\n", "utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    verify()
