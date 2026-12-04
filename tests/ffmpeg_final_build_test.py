"""Ensure raw log parsing cannot turn compilation/other commands into link evidence."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "ffmpeg_final_build",
    Path(__file__).resolve().parents[1] / "scripts/verify-ffmpeg-final-build.py")
final_build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(final_build)

PREFIX = "2026-11-21T12:31:04.0485884Z "


class FinalBuildTests(unittest.TestCase):
    def test_accepts_the_target_link_and_retains_only_selected_facts(self):
        parsed = final_build.link_command(
            PREFIX + "x86_64-w64-mingw32-g++ -shared -o libavcodec/avcodec-63.dll "
            "-lrav1e -l:OpenCL.a -lrav1e /opt/ct-ng/lib/libstdc++.a")
        self.assertEqual(parsed["libraries"], [":OpenCL.a", "rav1e"])
        self.assertEqual(parsed["explicitToolchainArchives"], ["libstdc++.a"])
        self.assertTrue(parsed["shared"])
        self.assertNotIn("/opt/", str(parsed))

    def test_rejects_compilation_strip_unshipped_and_unlogged_commands(self):
        for text in [
            PREFIX + "x86_64-w64-mingw32-gcc -c -o libavcodec/avcodec-63.dll -lrav1e",
            PREFIX + "x86_64-w64-mingw32-strip -o ffmpeg.exe ffmpeg_g.exe",
            PREFIX + "x86_64-w64-mingw32-g++ -o ffplay_g.exe -lrav1e",
            "x86_64-w64-mingw32-g++ -o ffmpeg_g.exe -lrav1e",
            PREFIX + "echo x86_64-w64-mingw32-g++ -o ffmpeg_g.exe -lrav1e",
        ]:
            with self.subTest(text=text):
                self.assertIsNone(final_build.link_command(text))

    def test_rejects_ambiguous_output_or_path_in_library_arguments(self):
        for text in [
            "-o ffmpeg_g.exe -o ffprobe_g.exe -lrav1e",
            "-o ffmpeg_g.exe -l../../private",
            "-o ffmpeg_g.exe",
        ]:
            with self.subTest(text=text), self.assertRaises(ValueError):
                final_build.link_command(PREFIX + "x86_64-w64-mingw32-g++ " + text)


if __name__ == "__main__":
    unittest.main()
