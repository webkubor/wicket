"""wicket-testmail：测试用临时收件箱。不连真实服务，接口用假的。"""
from __future__ import annotations

import importlib.machinery
import importlib.util
import io
import json
import os
import stat
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "wicket-testmail"


def load():
    loader = importlib.machinery.SourceFileLoader("wicket_testmail_under_test", str(SCRIPT))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


T = load()

MAILBOX = {"address": "t@catchmail.io", "total": 2, "messages": [
    {"id": "m1", "from": "Old <a@x.com>", "subject": "hello", "date": "2026-12-09T08:00:00Z"},
    {"id": "m2", "from": "Acme <no-reply@acme.dev>", "subject": "Sign in to Acme", "date": "2026-12-09T09:00:00Z"},
]}
MESSAGE = {"id": "m2", "from": "Acme <no-reply@acme.dev>", "to": ["t@catchmail.io"], "subject": "Sign in to Acme",
           "date": "2026-12-09T09:00:00Z", "body": {"text": "", "html": "<p>Your verification code is</p><p>482913</p>"},
           "attachments": []}


class TestmailTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.env = patch.dict(os.environ, {"WICKET_TESTMAIL_DIR": self.tmp.name})
        self.env.start()
        self.urls = []
        self.responses = {}

        def fake_get(url):
            self.urls.append(url)
            for key, value in self.responses.items():
                if key in url:
                    if isinstance(value, Exception):
                        raise value
                    return json.dumps(value).encode()
            raise AssertionError(f"unexpected url {url}")

        self.get = patch.object(T, "_http_get", fake_get)
        self.get.start()
        self.sleep = patch.object(T.time, "sleep", lambda s: None)
        self.sleep.start()

    def tearDown(self):
        self.get.stop()
        self.sleep.stop()
        self.env.stop()
        self.tmp.cleanup()

    def cli(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = T.main(list(args))
        return code, (json.loads(out.getvalue()) if out.getvalue().strip() else None), err.getvalue()

    def test_new_address_is_recorded_privately_without_network(self):
        code, a, _ = self.cli("new", "--json")
        self.assertEqual(code, 0)
        self.assertRegex(a["address"], r"^test-[0-9a-f]{8}@catchmail\.io$")
        self.assertTrue(a["readable"] and a["public"])
        self.assertEqual(a["retention_days"], 7)
        self.assertEqual(self.urls, [])
        f = Path(self.tmp.name) / "testmail.json"
        self.assertEqual(stat.S_IMODE(f.stat().st_mode), 0o600)
        self.assertEqual(self.cli("addresses", "--json")[1]["addresses"][0]["address"], a["address"])

    def test_inbox_lists_newest_first_and_reads_codes_from_latest_body(self):
        self.responses = {"/api/v1/message/m2": MESSAGE, "/api/v1/mailbox": MAILBOX}
        code, box, err = self.cli("inbox", "--json", "--address", "T@catchmail.io")
        self.assertEqual(code, 0, err)
        self.assertEqual([m["id"] for m in box["messages"]], ["m2", "m1"])
        self.assertEqual(box["messages"][0]["codes"], ["482913"])
        self.assertEqual(len(self.urls), 2)  # 列表一次 + 最新一封正文一次，不逐封取

    def test_all_reads_every_body_once_then_serves_from_cache(self):
        m1 = {**MESSAGE, "id": "m1", "subject": "hello", "body": {"text": "code 771205 for login", "html": ""}}
        self.responses = {"/api/v1/message/m2": MESSAGE, "/api/v1/message/m1": m1, "/api/v1/mailbox": MAILBOX}
        code, box, err = self.cli("inbox", "--json", "--all", "--address", "t@catchmail.io")
        self.assertEqual(code, 0, err)
        self.assertEqual([m["codes"] for m in box["messages"]], [["482913"], ["771205"]])
        self.assertTrue(all(m["checked"] for m in box["messages"]))
        self.assertEqual(len(self.urls), 3)
        f = Path(self.tmp.name) / "testmail-codes.json"
        self.assertEqual(stat.S_IMODE(f.stat().st_mode), 0o600)
        self.urls.clear()
        code, box, _ = self.cli("inbox", "--json", "--address", "t@catchmail.io")
        self.assertEqual([m["codes"] for m in box["messages"]], [["482913"], ["771205"]])
        self.assertEqual(len(self.urls), 1)  # 只取列表，正文都不用再读

    def test_read_extracts_code_from_html(self):
        self.responses = {"/api/v1/message/m2": MESSAGE}
        code, msg, err = self.cli("read", "--json", "--address", "t@catchmail.io", "--id", "m2")
        self.assertEqual(code, 0, err)
        self.assertEqual(msg["codes"], ["482913"])
        self.assertIn("482913", msg["body"])

    def test_rate_limit_retries_once(self):
        calls = {"n": 0}

        def flaky(url):
            calls["n"] += 1
            if calls["n"] == 1:
                raise T._RateLimited()
            return json.dumps({"messages": []}).encode()

        with patch.object(T, "_http_get", flaky):
            code, box, err = self.cli("inbox", "--json", "--address", "t@catchmail.io")
        self.assertEqual(code, 0, err)
        self.assertEqual(calls["n"], 2)

    def test_yopmail_is_entry_only(self):
        code, a, _ = self.cli("new", "--json", "--provider", "yopmail", "--name", "mytest")
        self.assertEqual(a["web_url"], "https://yopmail.com/?login=mytest")
        self.assertFalse(a["readable"])
        code, _, err = self.cli("inbox", "--json", "--address", "mytest@yopmail.com")
        self.assertEqual(code, 2)
        self.assertIn("没有接口", err)
        self.assertEqual(self.urls, [])

    def test_rejects_unknown_domains_and_bad_names(self):
        self.assertEqual(self.cli("inbox", "--json", "--address", "a@gmail.com")[0], 2)
        self.assertEqual(self.cli("new", "--json", "--name", "Bad Name!")[0], 2)
        self.assertEqual(self.cli("new", "--json", "--domain", "evil.com")[0], 2)
        self.assertEqual(self.cli("read", "--json", "--address", "t@catchmail.io", "--id", "../x")[0], 2)

    def test_local_dropin_adds_provider_and_reports_bad_ones(self):
        d = Path(self.tmp.name) / "test-inboxes.d"
        d.mkdir()
        (d / "mine.json").write_text(json.dumps({"providers": [
            {"id": "qa-box", "name": "QA", "domains": ["qa.example.dev"], "api": None, "web": "https://qa.example.dev/{name}"},
            {"id": "BAD", "domains": [], "api": "imap", "web": "http://x"},
        ]}))
        data = self.cli("providers", "--json")[1]
        self.assertIn("qa-box", [p["id"] for p in data["providers"]])
        self.assertEqual(len(data["errors"]), 1)
        self.assertEqual(self.cli("new", "--json", "--provider", "qa-box", "--name", "u1")[1]["web_url"],
                         "https://qa.example.dev/u1")


if __name__ == "__main__":
    unittest.main()
