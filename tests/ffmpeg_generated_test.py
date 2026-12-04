"""Reject unsafe source-cache inputs without extracting or executing them."""
import importlib.util
import io
from pathlib import Path
import tarfile
import tempfile
import unittest

spec = importlib.util.spec_from_file_location(
    "ffmpeg_generated",
    Path(__file__).resolve().parents[1] / "scripts/verify-ffmpeg-generated.py")
generated = importlib.util.module_from_spec(spec)
spec.loader.exec_module(generated)


class GeneratedSourceTests(unittest.TestCase):
    def archive(self, members):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        path = Path(directory.name) / "input.tar.xz"
        with tarfile.open(path, "w:xz") as output:
            for name, data, kind in members:
                member = tarfile.TarInfo(name)
                member.type = kind
                member.size = len(data) if kind == tarfile.REGTYPE else 0
                if kind == tarfile.SYMTYPE:
                    member.linkname = "../outside"
                output.addfile(member, io.BytesIO(data) if member.size else None)
        return path

    def test_reads_only_data_and_preserves_exact_bytes(self):
        source = b"#!/bin/sh\nexit 99\n"
        path = self.archive([
            ("./.svn/wc.db", b"metadata", tarfile.REGTYPE),
            ("./configure", source, tarfile.REGTYPE),
        ])
        files, database = generated.cached_files(path)
        self.assertEqual(database, b"metadata")
        self.assertEqual(files["configure"], source)

    def test_rejects_path_escape_links_duplicates_and_missing_metadata(self):
        for members in [
            [("../outside", b"x", tarfile.REGTYPE)],
            [("/absolute", b"x", tarfile.REGTYPE)],
            [("C:/outside", b"x", tarfile.REGTYPE)],
            [("linked", b"", tarfile.SYMTYPE)],
            [("a", b"x", tarfile.REGTYPE), ("a", b"y", tarfile.REGTYPE)],
            [("configure", b"data", tarfile.REGTYPE)],
        ]:
            with self.subTest(members=members), self.assertRaises(ValueError):
                generated.cached_files(self.archive(members))

    def test_generator_marker_does_not_exempt_implementation_changes(self):
        with self.assertRaises(ValueError):
            generated.generated_kind("libmp3lame/encoder.c", generated.AUTOMAKE,
                                     {"libmp3lame/encoder.am"})
        with self.assertRaises(ValueError):
            generated.generated_kind("Makefile.in", generated.AUTOMAKE, set())
        with self.assertRaises(ValueError):
            generated.generated_kind("configure", generated.GENERATORS["configure"], set())
        with self.assertRaises(ValueError):
            generated.generated_kind("Makefile.in", b"handwritten content", {"Makefile.am"})


if __name__ == "__main__":
    unittest.main()
