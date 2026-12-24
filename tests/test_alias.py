"""转发地址（wicket alias）与 Agent Mail 通道单测：不连 Cloudflare、不碰钥匙串、不调真实的 agently-cli。

运行：python3 -I -m unittest discover -s tests -v
"""
import importlib.machinery
import importlib.util
import json
import os
import stat
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

from test_wicket import load_module

ALIAS_SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "wicket-alias"


def load_alias():
    loader = importlib.machinery.SourceFileLoader("wicket_alias_under_test", str(ALIAS_SCRIPT))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


ZONES = [{"id": "z1", "name": "example.dev"}, {"id": "z2", "name": "quiet.dev"}, {"id": "z3", "name": "locked.dev"}]
RULES = {
    "z1": {"success": True, "result": [
        {"matchers": [{"type": "literal", "field": "to", "value": "Vex@Example.dev"}],
         "actions": [{"type": "forward", "value": ["Me@163.com"]}], "enabled": True},
        {"matchers": [{"type": "literal", "field": "to", "value": "bot@example.dev"}],
         "actions": [{"type": "worker", "value": ["mailbot"]}], "enabled": True},
        {"matchers": [{"type": "literal", "field": "to", "value": "off@example.dev"}],
         "actions": [{"type": "forward", "value": ["me@163.com"]}], "enabled": False},
        {"matchers": [{"type": "all"}], "actions": [{"type": "forward", "value": ["me@163.com"]}], "enabled": True},
    ]},
    "z2": {"success": True, "result": [{"matchers": [{"type": "all"}], "actions": [{"type": "drop"}], "enabled": True}]},
    "z3": {"success": False, "errors": [{"code": 10000, "message": "Authentication error"}]},
}


def fake_cloudflare(path, token, timeout=25):
    if path.startswith("/zones?"):
        return {"success": True, "result": ZONES, "result_info": {"total_pages": 1}}
    for zid, body in RULES.items():
        if path.startswith(f"/zones/{zid}/email/routing/rules"):
            return body
    raise AssertionError(path)


class AliasCliTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.env = patch.dict(os.environ, {"WICKET_ALIAS_CONFIG": str(Path(self.tmp.name) / "aliases.json")})
        self.env.start()
        self.a = load_alias()
        self.a.http_get = fake_cloudflare
        self.store = {}
        self.a.keychain_write = lambda token: self.store.__setitem__("token", token)
        self.a.keychain_read = lambda: self.store.get("token")
        self.a.keychain_delete = lambda: self.store.pop("token", None)

    def tearDown(self):
        self.env.stop()
        self.tmp.cleanup()

    def test_sync_keeps_forward_rules_and_explains_skipped(self):
        out = self.a.sync("t" * 40, auth="token")
        got = {(x["address"], x["target"], x["enabled"], x["catch_all"]) for x in out["aliases"]}
        self.assertEqual(got, {("vex@example.dev", "me@163.com", True, False),
                               ("off@example.dev", "me@163.com", False, False),
                               ("*@example.dev", "me@163.com", True, True)})
        self.assertEqual(out["skipped"], [{"address": "bot@example.dev", "reason": "交给 Worker 处理，不进邮箱"}])
        data = self.a.load()
        self.assertEqual((data["auth"], data["zones"]), ("token", ["example.dev"]))
        self.assertNotIn("t" * 40, Path(os.environ["WICKET_ALIAS_CONFIG"]).read_text())

    def test_resync_keeps_labels_and_manual_entries(self):
        self.a.sync("t" * 40)
        self.a.cmd_label(types.SimpleNamespace(address="vex@example.dev", label="小V"))
        self.a.cmd_add(types.SimpleNamespace(address="shop@other.com", target="me@163.com", label="购物"))
        out = self.a.sync("t" * 40)
        by = {x["address"]: x for x in out["aliases"]}
        self.assertEqual(by["vex@example.dev"]["label"], "小V")
        self.assertEqual(by["shop@other.com"]["source"], "manual")

    def test_synced_alias_cannot_be_removed_locally(self):
        self.a.sync("t" * 40)
        with self.assertRaises(self.a.AliasError):
            self.a.cmd_remove(types.SimpleNamespace(address="vex@example.dev"))
        self.a.cmd_add(types.SimpleNamespace(address="x@y.com", target="me@163.com", label=""))
        self.a.cmd_remove(types.SimpleNamespace(address="x@y.com"))
        self.assertNotIn("x@y.com", [x["address"] for x in self.a.load()["aliases"]])

    def test_add_rejects_bad_addresses(self):
        for address, target in (("nope", "me@163.com"), ("a@b.com", "nope")):
            with self.assertRaises(self.a.AliasError):
                self.a.cmd_add(types.SimpleNamespace(address=address, target=target, label=""))

    def test_rejected_token_gives_readable_error(self):
        self.a.http_get = lambda path, token, timeout=25: {
            "success": False, "errors": [{"code": 10000, "message": "Authentication error"}]}
        with self.assertRaises(self.a.AliasError) as ctx:
            self.a.sync("t" * 40)
        self.assertIn("不认这个令牌", str(ctx.exception))

    def test_wrangler_auth_asks_wrangler_for_token_each_time(self):
        self.a.wrangler_token = lambda: "w" * 40
        self.assertEqual(self.a.current_token({"auth": "wrangler"}), "w" * 40)
        self.store["token"] = "k" * 40
        self.assertEqual(self.a.current_token({"auth": "token"}), "k" * 40)


class AliasMatchTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.cfg = Path(self.tmp.name) / "aliases.json"
        self.env = patch.dict(os.environ, {"WICKET_ALIAS_CONFIG": str(self.cfg)})
        self.env.start()
        self.mc = load_module()
        self.cfg.write_text(json.dumps({"aliases": [
            {"address": "vex@example.dev", "target": "me@163.com", "enabled": True, "catch_all": False},
            {"address": "*@example.dev", "target": "me@163.com", "enabled": True, "catch_all": True},
            {"address": "off@example.dev", "target": "me@163.com", "enabled": False, "catch_all": False},
            {"address": "x@other.dev", "target": "else@gmail.com", "enabled": True, "catch_all": False},
        ]}))

    def tearDown(self):
        self.env.stop()
        self.tmp.cleanup()

    def test_load_aliases_filters_by_target_and_enabled(self):
        self.assertEqual([a["address"] for a in self.mc.load_aliases("Me@163.com")],
                         ["vex@example.dev", "*@example.dev"])
        self.assertEqual(len(self.mc.load_aliases()), 3)

    def test_alias_of_prefers_exact_then_catch_all(self):
        aliases = self.mc.load_aliases("me@163.com")
        self.assertEqual(self.mc.alias_of(["any@example.dev", "vex@example.dev"], aliases), "vex@example.dev")
        self.assertEqual(self.mc.alias_of(["any@example.dev"], aliases), "any@example.dev")
        self.assertEqual(self.mc.alias_of(["me@163.com"], aliases), "")
        self.assertEqual(self.mc.alias_of([], aliases), "")

    def test_header_addresses_lowercases_and_dedupes(self):
        got = self.mc.header_addresses('"V" <Vex@Example.dev>, me@163.com', "vex@example.dev")
        self.assertEqual(got, ["vex@example.dev", "me@163.com"])

    def test_missing_or_broken_config_means_no_aliases(self):
        self.cfg.write_text("{not json")
        self.assertEqual(self.mc.load_aliases(), [])


class IndexConn:
    """假 IMAP：uid → 收件地址。记录每次取了哪些 uid。"""

    def __init__(self, mailbox):
        self.mailbox = mailbox
        self.fetched = []

    def uid(self, cmd, *args):
        if cmd == "SEARCH":
            return "OK", [" ".join(str(u) for u in sorted(self.mailbox)).encode()]
        if cmd == "FETCH":
            uids = [int(u) for u in args[0].split(",")]
            self.fetched.append(uids)
            data = []
            for u in uids:
                data.append((f"{u} (UID {u} BODY[HEADER.FIELDS (TO CC)] {{9}}".encode(),
                             f"To: {self.mailbox[u]}\r\n\r\n".encode()))
                data.append(b")")
            return "OK", data
        raise AssertionError(cmd)


class AliasIndexTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.env = patch.dict(os.environ, {"WICKET_ALIAS_CONFIG": str(Path(self.tmp.name) / "aliases.json")})
        self.env.start()
        self.mc = load_module()
        self.mc.ALIAS_INDEX_CHUNK = 2
        self.acc = {"key": "me@163.com"}
        self.box = {1: "vex@example.dev", 2: "me@163.com", 3: "me@163.com", 4: "shop@example.dev", 5: "me@163.com"}

    def tearDown(self):
        self.env.stop()
        self.tmp.cleanup()

    def test_backfills_whole_inbox_and_records_only_foreign_recipients(self):
        idx = self.mc.alias_index_update(IndexConn(self.box), self.acc, budget=5)
        self.assertTrue(idx["complete"])
        self.assertEqual(idx["hits"], {"1": ["vex@example.dev"], "4": ["shop@example.dev"]})
        raw = self.mc._alias_index_path(self.acc).read_text()
        self.assertNotIn("subject", raw.lower())

    def test_zero_budget_stops_early_then_resumes(self):
        first = self.mc.alias_index_update(IndexConn(self.box), self.acc, budget=0)
        self.assertFalse(first["complete"])
        self.assertEqual(set(first["hits"]), {"4"})
        second = self.mc.alias_index_update(IndexConn(self.box), self.acc, budget=5)
        self.assertTrue(second["complete"])
        self.assertEqual(set(second["hits"]), {"1", "4"})

    def test_second_run_only_fetches_new_mail_and_drops_deleted(self):
        self.mc.alias_index_update(IndexConn(self.box), self.acc, budget=5)
        box = {k: v for k, v in self.box.items() if k != 1}
        box[6] = "vex@example.dev"
        conn = IndexConn(box)
        idx = self.mc.alias_index_update(conn, self.acc, budget=5)
        self.assertEqual(conn.fetched, [[6]])
        self.assertEqual(set(idx["hits"]), {"4", "6"})


FAKE_AGENTLY = r'''#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
mode = os.environ.get("FAKE_AGENTLY_MODE", "ok")
log = os.environ.get("FAKE_AGENTLY_LOG")
if log:
    with open(log, "a") as f:
        f.write(json.dumps(args) + "\n")
def out(data):
    print(json.dumps({"ok": True, "data": data}))
    print("tip: run agently-cli --help")
    sys.exit(0)
if args == ["--version"]:
    print("agently-cli 1.2.3"); sys.exit(0)
if mode == "expired":
    print(json.dumps({"ok": False, "error": {"type": "invalid_grant", "message": "token expired"}})); sys.exit(1)
if args == ["+me"]:
    out({"aliases": [{"email": "Bot@agent.qq.com", "is_primary": True}]})
msgs = [{"message_id": "msg_1", "subject": "Your code 482913", "from": {"name": "GitHub", "email": "noreply@github.com"},
         "to": [{"email": "bot@agent.qq.com"}], "created_at": "2026-12-08T09:00:00+08:00", "is_read": False,
         "snippet": "code 482913"},
        {"message_id": "msg_2", "subject": "Hello", "from": {"email": "friend@x.com"},
         "to": [{"email": "bot@agent.qq.com"}], "created_at": "2026-12-07T09:00:00+08:00", "is_read": True,
         "snippet": "hi"}]
if args[:2] == ["message", "+list"] or args[:2] == ["message", "+search"]:
    out({"data": msgs, "pagination": {"has_more": False}})
if args[:2] == ["message", "+read"]:
    out({"subject": "Your code 482913", "from": {"name": "GitHub", "email": "noreply@github.com"},
         "to": [{"email": "bot@agent.qq.com"}], "created_at": "2026-12-08T09:00:00+08:00",
         "body": "<p>Your code is <b>482913</b></p>", "body_format": "HTML"})
if args[:2] == ["message", "+send"]:
    if "--confirmed" not in args or mode == "pending":
        out({"confirmation_required": True, "confirmation_token": "tok", "expires_in": 300})
    out({"queued": True})
print(json.dumps({"ok": False, "error": {"type": "bad_args", "message": "unknown"}})); sys.exit(2)
'''


class AgentMailTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.bin = root / "agently-cli"
        self.bin.write_text(FAKE_AGENTLY)
        self.bin.chmod(self.bin.stat().st_mode | stat.S_IXUSR)
        self.log = root / "calls.log"
        self.env = patch.dict(os.environ, {"WICKET_AGENTLY_BIN": str(self.bin),
                                           "WICKET_AGENTLY_CONFIG": str(root / "agently.json"),
                                           "FAKE_AGENTLY_LOG": str(self.log), "FAKE_AGENTLY_MODE": "ok"})
        self.env.start()
        self.mc = load_module()

    def tearDown(self):
        self.env.stop()
        self.tmp.cleanup()

    def calls(self):
        return [json.loads(line) for line in self.log.read_text().splitlines()] if self.log.exists() else []

    def test_account_appears_once_logged_in_and_is_cached(self):
        acc = self.mc.agently_account()
        self.assertEqual((acc["key"], acc["channel"], acc["provider"]), ("bot@agent.qq.com", "agently", "agentmail"))
        self.mc.agently_account()
        self.assertEqual(self.calls().count(["+me"]), 1)

    def test_not_installed_means_no_account_and_no_file(self):
        with patch.dict(os.environ, {"WICKET_AGENTLY_BIN": ""}):
            self.assertIsNone(self.mc.agently_account())
            self.assertFalse(self.mc.agently_status()["installed"])
        self.assertFalse(self.mc.agently_config().exists())

    def test_expired_login_is_remembered_then_retried_after_an_hour(self):
        with patch.dict(os.environ, {"FAKE_AGENTLY_MODE": "expired"}):
            self.assertIsNone(self.mc.agently_account())
            self.assertIsNone(self.mc.agently_account())
            self.assertEqual(self.calls().count(["+me"]), 1)
            status = self.mc.agently_status()
            self.assertEqual((status["installed"], status["logged_in"], status["version"]), (True, False, "1.2.3"))
        state = self.mc.agently_state()
        state["checked_at"] = "2020-01-01T00:00:00+08:00"
        self.mc._save_agently_state(state)
        self.assertEqual(self.mc.agently_account()["email"], "bot@agent.qq.com")

    def test_hidden_account_is_not_listed(self):
        self.mc.agently_account()
        self.mc._save_agently_state({**self.mc.agently_state(), "hidden": True})
        self.assertIsNone(self.mc.agently_account())

    def test_list_rows_match_imap_shape(self):
        rows = self.mc.agently_list({"key": "bot@agent.qq.com"}, limit=5)
        self.assertEqual([r["uid"] for r in rows], ["msg_1", "msg_2"])
        first = rows[0]
        self.assertEqual((first["sender"], first["read"], first["channel"], first["to"], first["alias"]),
                         ("GitHub <noreply@github.com>", False, "agently", "bot@agent.qq.com", ""))

    def test_sender_search_filters_locally(self):
        rows = self.mc.agently_list({"key": "bot@agent.qq.com"}, query="friend", scope="sender")
        self.assertEqual([r["uid"] for r in rows], ["msg_2"])

    def test_read_turns_html_into_text_and_finds_code(self):
        msg = self.mc.agently_read({"key": "bot@agent.qq.com"}, "msg_1")
        self.assertIn("482913", msg["body"])
        self.assertNotIn("<b>", msg["body"])
        self.assertEqual(msg["codes"], ["482913"])

    def test_stats_counts_unread_without_total(self):
        stats = self.mc.agently_stats({"key": "bot@agent.qq.com"})
        self.assertEqual((stats["unread"], stats["total"], stats["unread_capped"]), (2, None, False))

    def test_send_passes_each_recipient_separately(self):
        self.mc.agently_send("bot@agent.qq.com", "a@x.com, b@x.com", "c@x.com", "hi", "body")
        sent = self.calls()[-1]
        self.assertEqual(sent[:2], ["message", "+send"])
        self.assertEqual([sent[i + 1] for i, v in enumerate(sent) if v == "--to"], ["a@x.com", "b@x.com"])
        self.assertEqual([sent[i + 1] for i, v in enumerate(sent) if v == "--cc"], ["c@x.com"])
        self.assertIn("--confirmed", sent)

    def test_send_hands_attachments_over_as_relative_paths_and_cleans_up(self):
        seen = {}

        def fake(args, timeout=60, cwd=None):
            paths = [args[i + 1] for i, v in enumerate(args) if v == "--attachment"]
            seen.update(cwd=cwd, paths=paths, data=[(Path(cwd) / p).read_bytes() for p in paths])
            return {"queued": True}
        with patch.object(self.mc, "run_agently", fake):
            self.mc.agently_send("bot@agent.qq.com", "a@x.com", None, "hi", "body",
                                 [{"name": "同名.txt", "data": b"1"}, {"name": "同名.txt", "data": b"2"}])
        self.assertEqual(seen["data"], [b"1", b"2"])
        self.assertTrue(all(not p.startswith("/") for p in seen["paths"]))
        self.assertFalse(Path(seen["cwd"]).exists())

    def test_send_that_stays_pending_is_an_error_not_success(self):
        with patch.dict(os.environ, {"FAKE_AGENTLY_MODE": "pending"}):
            with self.assertRaises(self.mc.WicketError) as ctx:
                self.mc.agently_send("bot@agent.qq.com", "a@x.com", None, "hi", "body")
        self.assertIn("没有把这封信发出去", str(ctx.exception))

    def test_expired_login_surfaces_as_relogin_message(self):
        with patch.dict(os.environ, {"FAKE_AGENTLY_MODE": "expired"}):
            with self.assertRaises(self.mc.WicketError) as ctx:
                self.mc.agently_list({"key": "bot@agent.qq.com"})
        self.assertEqual(str(ctx.exception), self.mc.AGENTLY_LOGIN_EXPIRED)


if __name__ == "__main__":
    unittest.main()
