"""常驻取信服务（wicket serve）单测：连接复用、列表缓存、标已读同步、socket 往返。不连真实邮箱。

运行：python3 -I -m unittest discover -s tests -v
"""
import json
import os
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from test_wicket import load_module

ACC = {"key": "me@x.com", "email": "me@x.com", "imap_host": "imap.x.com", "imap_port": 993,
       "secret": "secret://email/me@x.com", "channel": "imap", "server_search": True}


class FakeImap:
    """记下每条命令；EXISTS / UIDNEXT 可改，用来模拟进了新信。"""
    instances = []

    def __init__(self, *a, **k):
        self.calls = []
        self.uidnext = 103
        self.exists = 3
        self.seen = {"101": True, "102": False, "103": False}
        self.untagged_responses = {}
        FakeImap.instances.append(self)

    def login(self, *a):
        self.calls.append("LOGIN")
        return "OK", [b""]

    def select(self, box, readonly=True):
        self.calls.append("SELECT")
        self.untagged_responses = {"UIDVALIDITY": [b"7"], "UIDNEXT": [str(self.uidnext).encode()]}
        return "OK", [str(self.exists).encode()]

    def noop(self):
        self.calls.append("NOOP")
        return "OK", [b""]

    def logout(self):
        self.calls.append("LOGOUT")

    def uid(self, cmd, *args):
        self.calls.append(f"UID {cmd}" + (f" {args[0]}" if cmd == "SEARCH" else ""))
        if cmd == "SEARCH":
            return "OK", [" ".join(str(u) for u in range(101, self.uidnext + 1 if self.exists > 3 else 104)).encode()]
        if cmd == "FETCH" and "HEADER.FIELDS" in args[1]:
            out = []
            for u in args[0].split(","):
                flag = b"\\Seen" if self.seen.get(u) else b""
                out.append((f"{u} (UID {u} FLAGS (".encode() + flag + b") BODY[HEADER] {10}",
                            f"From: a{u}@y.com\r\nSubject: s{u}\r\nDate: Mon, 07 Dec 2026 09:00:00 +0800\r\n\r\n".encode()))
                out.append(b")")
            return "OK", out
        if cmd == "FETCH":  # FLAGS only
            return "OK", [
                b"1 (UID " + u.encode() + b" FLAGS (" + (b"\\Seen" if self.seen.get(u) else b"") + b"))"
                for u in args[0].split(",")
            ]
        if cmd == "STORE":
            self.seen[args[0]] = args[1] == "+FLAGS"
            return "OK", [b""]
        return "OK", [b""]


class ServeTests(unittest.TestCase):
    def setUp(self):
        FakeImap.instances = []
        self.mc = load_module()
        self.mc.imaplib.IMAP4_SSL = FakeImap
        self.mc.read_secret = lambda ref: "pw"
        self.mc.load_aliases = lambda key: []
        self.mc._IN_SERVER = True
        self.mc._POOL.clear()
        self.mc._LIST_CACHE.clear()

    def tearDown(self):
        self.mc._IN_SERVER = False

    def test_connection_is_reused_and_dropped_after_network_error(self):
        with self.mc.ImapSession(ACC):
            pass
        with self.mc.ImapSession(ACC):
            pass
        self.assertEqual(len(FakeImap.instances), 1)
        self.assertEqual(FakeImap.instances[0].calls.count("LOGIN"), 1)
        with self.assertRaises(OSError):
            with self.mc.ImapSession(ACC):
                raise OSError("broken pipe")
        with self.mc.ImapSession(ACC):
            pass
        self.assertEqual(len(FakeImap.instances), 2)  # 坏连接丢掉，重新连

    def test_business_error_keeps_connection(self):
        with self.assertRaises(self.mc.WicketError):
            with self.mc.ImapSession(ACC):
                raise self.mc.WicketError("找不到这封信")
        with self.mc.ImapSession(ACC):
            pass
        self.assertEqual(len(FakeImap.instances), 1)

    def test_password_check_never_pooled(self):
        with self.mc.ImapSession(ACC, password="new"):
            pass
        self.assertEqual(self.mc._POOL, {})
        self.assertIn("LOGOUT", FakeImap.instances[0].calls)

    def test_unchanged_mailbox_only_refreshes_flags(self):
        first = self.mc.imap_list(ACC, "INBOX", 3)
        conn = FakeImap.instances[0]
        self.assertEqual([r["uid"] for r in first], ["103", "102", "101"])
        conn.calls.clear()
        conn.seen["102"] = True  # 别的客户端读了这封
        self.mc._LIST_CACHE[(ACC["key"], "INBOX", 3)]["checked"] -= 60
        again = self.mc.imap_list(ACC, "INBOX", 3)
        self.assertNotIn("UID SEARCH ALL", conn.calls)
        self.assertEqual({r["uid"]: r["read"] for r in again}["102"], True)

    def test_new_mail_triggers_full_reload(self):
        self.mc.imap_list(ACC, "INBOX", 3)
        conn = FakeImap.instances[0]
        conn.uidnext, conn.exists = 104, 4
        self.mc._LIST_CACHE[(ACC["key"], "INBOX", 3)]["checked"] -= 60
        conn.calls.clear()
        rows = self.mc.imap_list(ACC, "INBOX", 3)
        self.assertTrue(any(c.startswith("UID SEARCH") for c in conn.calls))
        self.assertEqual(rows[0]["uid"], "104")

    def test_fresh_window_skips_network(self):
        self.mc.imap_list(ACC, "INBOX", 3)
        conn = FakeImap.instances[0]
        conn.calls.clear()
        self.mc.imap_list(ACC, "INBOX", 3)
        self.assertEqual(conn.calls, [])

    def test_mark_updates_cached_rows(self):
        self.mc.imap_list(ACC, "INBOX", 3)
        self.mc.imap_mark(ACC, "103", True)
        rows = self.mc.imap_list(ACC, "INBOX", 3)
        self.assertTrue({r["uid"]: r["read"] for r in rows}["103"])

    def test_outside_server_nothing_is_cached_or_pooled(self):
        self.mc._IN_SERVER = False
        self.mc.imap_list(ACC, "INBOX", 3)
        self.mc.imap_list(ACC, "INBOX", 3)
        self.assertEqual(len(FakeImap.instances), 2)
        self.assertEqual(self.mc._LIST_CACHE, {})


class SocketRoundTripTests(unittest.TestCase):
    """真起一个服务线程，经 Unix socket 发命令，结果和本地跑一致；版本对不上就拒绝。"""

    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="wks", dir="/tmp")  # Unix socket 路径不能太长
        self.env = patch.dict(os.environ, {"WICKET_SERVE_DIR": self.tmp, "WICKET_SERVE_IDLE": "2"})
        self.env.start()
        self.mc = load_module()
        self.mc.collect_accounts = lambda: [dict(ACC)]
        self.mc.fetch_messages = lambda acc, folder, limit, alias=None: [
            {"account": acc["key"], "uid": "1", "subject": "hi", "channels": sorted(self.mc.enabled_channels())}]
        self.out, self.err = sys.stdout, sys.stderr
        self.t = threading.Thread(target=self.mc.run_server, daemon=True)
        self.t.start()
        deadline = time.monotonic() + 3
        while not (Path(self.tmp) / "serve.sock").exists() and time.monotonic() < deadline:
            time.sleep(0.02)

    def tearDown(self):
        self.t.join(timeout=6)
        sys.stdout, sys.stderr = self.out, self.err
        self.env.stop()
        import shutil
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_round_trip_with_per_request_channels(self):
        os.environ["WICKET_CHANNELS"] = "imap,lark"
        try:
            res = self.mc._serve_call(["list", "--json", "--limit", "5"])
        finally:
            os.environ.pop("WICKET_CHANNELS", None)
        self.assertIsNotNone(res)
        self.assertEqual(res["code"], 0)
        rows = json.loads(res["out"])
        self.assertEqual(rows[0]["subject"], "hi")
        self.assertEqual(rows[0]["channels"], ["imap", "lark"])
        sock = Path(self.tmp) / "serve.sock"
        self.assertEqual(oct(sock.stat().st_mode & 0o777), "0o600")
        self.assertEqual(oct(Path(self.tmp).stat().st_mode & 0o777), "0o700")

    def test_unknown_command_and_stale_version_refused(self):
        self.assertIsNone(self.mc._serve_call(["send", "--json"]))
        self.mc._serve_stamp = lambda: "other-version"
        self.assertIsNone(self.mc._serve_call(["list", "--json"]))


if __name__ == "__main__":
    unittest.main()
