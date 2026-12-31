import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from test_wicket import load_module


class LibraryTest(unittest.TestCase):
    def test_bundled_cli_preserves_signed_resources(self):
        source = Path(__file__).resolve().parents[1] / "scripts"
        with tempfile.TemporaryDirectory() as root:
            folder = Path(root)
            for name in ("wicket", "wicket_attachments.py", "wicket_downloads.py", "wicket_library.py", "wicket_replies.py", "wicket_send_hooks.py"):
                shutil.copy(source / name, folder)
            subprocess.run([sys.executable, "-I", str(folder / "wicket"), "--help"],
                           check=True, stdout=subprocess.DEVNULL)
            self.assertFalse((folder / "__pycache__").exists())

    def test_partial_resume_and_search(self):
        w = load_module()
        lib = w.wicket_library
        acc = {"key": "a", "channel": "lark", "send_as_aliases": ["alias@example.org"]}
        def page(uid, cursor):
            return {"cursor": cursor, "scanned": 1, "messages": [{
                "uid": uid, "attachments": [{"id": "1", "filename": "文件.PDF"}]}]}

        with tempfile.TemporaryDirectory() as root, patch.object(Path, "home", return_value=Path(root)), \
                patch.object(w.wicket_attachments, "scan", side_effect=[
                    page("old", ""), page("new", "next"), OSError(), page("last", "")]) as fetch:
            lib.scan(w, acc)
            self.assertTrue(lib.scan(w, acc, restart=True)["more"])
            with self.assertRaises(OSError):
                lib.scan(w, acc)
            self.assertEqual(lib.search([acc], "alias@ 文件.pdf")["total"], 2)
            self.assertFalse(lib.scan(w, acc)["more"])
            self.assertEqual(fetch.call_args.args[-1], "next")
            self.assertEqual({r["uid"] for r in lib.search([acc], "")["items"]}, {"new", "last"})
            self.assertEqual(lib.search([{**acc, "key": "b"}], "")["total"], 0)
            self.assertEqual(len(lib.search([acc], "", 1)["items"]), 1)
