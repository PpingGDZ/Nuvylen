"""Synthetic bounds tests; these never load a DLL or execute a media component."""
import importlib.util
from pathlib import Path
import struct
import unittest

spec = importlib.util.spec_from_file_location(
    "ffmpeg_scope", Path(__file__).resolve().parents[1] / "scripts/verify-ffmpeg-scope.py")
scope = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scope)


def image():
    data = bytearray(2048)
    data[:2] = b"MZ"
    struct.pack_into("<I", data, 0x3c, 0x80)
    data[0x80:0x84] = b"PE\0\0"
    struct.pack_into("<HHIIIHH", data, 0x84, 0x8664, 1, 0, 0, 0, 240, 0)
    struct.pack_into("<H", data, 0x98, 0x20b)
    struct.pack_into("<Q", data, 0x98 + 24, 0x400000)
    struct.pack_into("<I", data, 0x98 + 108, 16)
    struct.pack_into("<IIII", data, 0x98 + 240 + 8, 1536, 0x1000, 1536, 512)
    return data


def directory(data, number, rva, length):
    struct.pack_into("<II", data, 0x98 + 112 + 8 * number, rva, length)


class ImportTests(unittest.TestCase):
    def test_empty_image(self):
        self.assertEqual(scope.pe_imports(image()), {"ordinary": [], "delay": []})

    def test_ordinary_and_delay_names_are_normalized_and_deduplicated(self):
        data = image()
        directory(data, 1, 0x1000, 60)
        for offset in (512, 532):
            struct.pack_into("<IIIII", data, offset, 1, 0, 0, 0x1200, 0)
        directory(data, 13, 0x1100, 64)
        struct.pack_into("<8I", data, 768, 1, 0x1220, 0, 0, 0, 0, 0, 0)
        data[1024:1037] = b"KERNEL32.dll\0"
        data[1056:1069] = b"AVCODEC-1.dll\0"
        self.assertEqual(scope.pe_imports(data),
                         {"ordinary": ["kernel32.dll"], "delay": ["avcodec-1.dll"]})

    def test_legacy_delay_virtual_address(self):
        data = image()
        directory(data, 13, 0x1000, 64)
        struct.pack_into("<8I", data, 512, 0, 0x401200, 0, 0, 0, 0, 0, 0)
        data[1024:1037] = b"KERNEL32.dll\0"
        self.assertEqual(scope.pe_imports(data)["delay"], ["kernel32.dll"])

    def test_truncated_headers_and_sections(self):
        data = image()
        for length in (0, 63, 151, 391, 450, 1024):
            with self.subTest(length=length), self.assertRaises(ValueError):
                scope.pe_imports(data[:length])

    def test_unbacked_and_unterminated_import_tables(self):
        data = image()
        directory(data, 1, 0x2000, 40)
        with self.assertRaises(ValueError):
            scope.pe_imports(data)
        directory(data, 1, 0x1000, 20)
        struct.pack_into("<IIIII", data, 512, 1, 0, 0, 0x1200, 0)
        data[1024:1037] = b"KERNEL32.dll\0"
        with self.assertRaisesRegex(ValueError, "Unterminated"):
            scope.pe_imports(data)

    def test_names_cannot_cross_raw_section_bounds(self):
        data = image()
        directory(data, 1, 0x1000, 40)
        struct.pack_into("<IIIII", data, 512, 1, 0, 0, 0x15fc, 0)
        data[2044:2048] = b"long"
        data.extend(b".dll\0")
        with self.assertRaises(ValueError):
            scope.pe_imports(data)

    def test_invalid_delay_attributes_and_non_dll_names(self):
        data = image()
        directory(data, 13, 0x1000, 64)
        struct.pack_into("<8I", data, 512, 2, 0x1200, 0, 0, 0, 0, 0, 0)
        with self.assertRaisesRegex(ValueError, "attributes"):
            scope.pe_imports(data)
        struct.pack_into("<8I", data, 512, 1, 0x1200, 0, 0, 0, 0, 0, 0)
        data[1024:1036] = b"../evil.dll\0"
        with self.assertRaises(ValueError):
            scope.pe_imports(data)

    def test_workspace_paths_reject_escape(self):
        for value in ("../outside", "/absolute", "C:/private", "a\\b"):
            with self.subTest(path=value), self.assertRaises(ValueError):
                scope.checked_path(value)


if __name__ == "__main__":
    unittest.main()
