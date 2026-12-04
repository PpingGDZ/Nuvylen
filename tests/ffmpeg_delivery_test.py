"""Exercise delivery boundaries with small local fixtures, never upstream code."""
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
import zipfile


ROOT = Path(__file__).resolve().parent.parent


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


prepare = load("prepare_delivery", "prepare-ffmpeg-delivery.py")
verify = load("verify_delivery", "verify-ffmpeg-delivery.py")


def member(name, data=b"source"):
    return {"file": name, "bytes": len(data),
            "sha256": hashlib.sha256(data).hexdigest()}


class DeliveryTests(unittest.TestCase):
    def test_alternatives_preserve_simultaneous_obligations(self):
        self.assertEqual(prepare.select_rust_license("MIT/Apache-2.0"), "MIT")
        self.assertEqual(prepare.select_rust_license(
            "(MIT OR Apache-2.0) AND Unicode-3.0"), "MIT AND Unicode-3.0")
        self.assertEqual(prepare.select_rust_license(
            "Apache-2.0 WITH LLVM-exception"), "Apache-2.0 WITH LLVM-exception")
        for expression in ["MIT AND GPL-3.0", "Unknown", "(MIT OR Unknown)"]:
            with self.assertRaises(ValueError):
                prepare.select_rust_license(expression)

    def test_paths_reject_escapes_and_ambiguous_windows_names(self):
        for name in ["../outside", "/absolute", "C:/outside", "a\\b",
                     "a//b", "a/./b", "a/../b", ""]:
            for fn in [prepare.checked_relative, verify.safe_name]:
                with self.subTest(name=name, fn=fn.__name__):
                    with self.assertRaises(ValueError):
                        fn(name)

    def test_source_file_hash_and_length_are_checked(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            (base / "source").write_bytes(b"source")
            self.assertEqual(prepare.checked_file(
                base, "source", 6, member("source")["sha256"]), base / "source")
            for size, sha in [(7, None), (6, "0" * 64)]:
                with self.assertRaises(ValueError):
                    prepare.checked_file(base, "source", size, sha)

    def test_source_symlink_is_rejected_when_platform_allows_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            (base / "original").write_bytes(b"source")
            try:
                (base / "linked").symlink_to(base / "original")
            except OSError:
                self.skipTest("Windows does not allow creating a symlink here.")
            with self.assertRaises(ValueError):
                prepare.checked_file(base, "linked")

    def test_independent_parts_have_no_duplicates_or_oversize_members(self):
        records = [member("b", b"1234"), member("a", b"1234"), member("c", b"1")]
        self.assertEqual([[r["file"] for r in g] for g in
                          prepare.partition_inputs(records, 5)], [["a"], ["b", "c"]])
        for records in [[member("a"), member("A")], [member("a", b"x" * 7)],
                        [{"file": "a", "bytes": -1}]]:
            with self.assertRaises(ValueError):
                prepare.partition_inputs(records, 6)

    def archive_fixture(self, base, names=None, special=False):
        names = names or ["source"]
        path = base / "fixture.zip"
        with zipfile.ZipFile(path, "w") as archive:
            for name in names:
                info = zipfile.ZipInfo(name)
                info.create_system = 3
                info.external_attr = (0o120777 if special else 0o100644) << 16
                archive.writestr(info, b"source")
        return path, {"bytes": path.stat().st_size,
                      "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                      "members": [member(name) for name in set(names)]}

    def test_archive_readback_and_missing_asset(self):
        with tempfile.TemporaryDirectory() as tmp:
            path, asset = self.archive_fixture(Path(tmp))
            self.assertEqual(verify.check_archive(path, asset), 1)
            path.unlink()
            with self.assertRaises(ValueError):
                verify.check_archive(path, asset)

    def test_archive_tampering_and_wrong_inner_digest(self):
        with tempfile.TemporaryDirectory() as tmp:
            path, asset = self.archive_fixture(Path(tmp))
            asset["members"][0]["sha256"] = "0" * 64
            with self.assertRaisesRegex(ValueError, "member digest"):
                verify.check_archive(path, asset)
            path.write_bytes(path.read_bytes()[:-1] + b"x")
            with self.assertRaisesRegex(ValueError, "asset digest"):
                verify.check_archive(path, asset)

    def test_archive_traversal_case_collision_and_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            for names, special in [(["../escape"], False),
                                   (["A", "a"], False), (["link"], True)]:
                path, asset = self.archive_fixture(Path(tmp), names, special)
                with self.assertRaises(ValueError):
                    verify.check_archive(path, asset)
            self.assertFalse((Path(tmp).parent / "escape").exists())

    def test_manifest_rejects_changed_scope_before_opening_assets(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "SOURCE_DELIVERY.json").write_text(json.dumps({
                "schemaVersion": 1, "passed": True, "releaseCleared": False,
                "selectedStages": 88}), "utf-8")
            with self.assertRaisesRegex(ValueError, "scope"):
                verify.verify(Path(tmp))


if __name__ == "__main__":
    unittest.main()
