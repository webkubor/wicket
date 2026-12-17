"""只用临时目录和模拟废纸篓，不触碰真实下载。"""
import importlib.util
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("wicket_downloads", Path(__file__).resolve().parents[1] / "scripts/wicket_downloads.py")
downloads = importlib.util.module_from_spec(spec)
spec.loader.exec_module(downloads)


class DownloadTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        home = patch.object(Path, "home", return_value=self.home)
        home.start()
        self.addCleanup(home.stop)
        self.folder = self.home / "Downloads"
        self.folder.mkdir()
        self.file = self.folder / "说明.pdf"
        self.file.write_bytes(b"data")

    def register(self, filename="说明.pdf"):
        return downloads.register(filename, "user@example.org", "m1", "INBOX", "a1", "../original.pdf")

    def test_register_and_trash_selected_only(self):
        record = self.register()
        other = self.folder / "other.pdf"
        other.write_bytes(b"other")
        second = self.register(other.name)
        self.assertEqual(downloads.list_downloads(), [second, record])
        self.assertEqual(record["size"], 4)
        self.assertEqual(record["original_name"], "../original.pdf")
        self.assertNotIn("digest", record)
        self.assertEqual((self.home / ".config/wicket/downloads.sqlite3").stat().st_mode & 0o777, 0o600)
        with patch.object(downloads.sys, "platform", "darwin"), patch.object(
                downloads.subprocess, "run", side_effect=lambda cmd, **_: Path(cmd[-1]).rename(self.home / "trashed")) as run:
            self.assertEqual(downloads.clear([record["id"], record["id"], "unknown"]), {"removed": 1, "skipped": 1})
            self.assertEqual(run.call_args.args[0], ["/usr/bin/trash", str(self.file)])
        self.assertTrue(other.exists())
        self.assertEqual(downloads.list_downloads(), [second])
        self.assertEqual((self.home / "trashed").read_bytes(), b"data")

    def test_replacement_with_identical_content_and_modified_content_with_same_size_and_time(self):
        record = self.register()
        info = self.file.stat()
        with patch.object(downloads, "_trash") as trash:
            self.file.write_bytes(b"edit")
            os.utime(self.file, ns=(info.st_atime_ns, info.st_mtime_ns))
            self.assertEqual(downloads.clear([record["id"]])["skipped"], 1)
            self.file.rename(self.home / "moved")
            self.file.write_bytes(b"data")
            os.utime(self.file, ns=(info.st_atime_ns, info.st_mtime_ns))
            self.assertEqual(downloads.clear([record["id"]])["skipped"], 1)
            trash.assert_not_called()
        self.assertEqual(self.file.read_bytes(), b"data")

    def test_reject_traversal_and_links(self):
        for name in ("", "..", ".", "sub/file", "../other", "/outside", "sub\\other"):
            with self.assertRaises(ValueError):
                self.register(name)
        record = self.register()
        moved = self.file.rename(self.home / "real")
        self.file.symlink_to(moved)
        with self.assertRaises((ValueError, OSError)):
            self.register()
        with patch.object(downloads, "_trash") as trash:
            self.assertEqual(downloads.clear([record["id"]])["skipped"], 1)
            self.file.unlink()
            self.assertEqual(downloads.clear([record["id"]])["skipped"], 1)
            self.folder.rmdir()
            self.folder.symlink_to(self.home)
            with self.assertRaises(ValueError):
                self.register("real")
            trash.assert_not_called()

    def test_failed_trash_keeps_file_and_record(self):
        record = self.register()
        with patch.object(downloads, "_trash", side_effect=OSError):
            self.assertEqual(downloads.clear([record["id"]]), {"removed": 0, "skipped": 1})
        self.assertEqual(downloads.list_downloads(), [record])
        self.assertTrue(self.file.exists())
