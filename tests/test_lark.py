"""飞书 / Lark 企业邮箱通道单测：用假的 lark-cli，不联网、不碰真实登录态。

运行：python3 -I -m unittest discover -s tests -v
"""
import json
import os
import stat
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from test_wicket import load_module

READ_SCOPES = ("mail:user_mailbox:readonly mail:user_mailbox.message:readonly mail:user_mailbox.message.address:read "
               "mail:user_mailbox.message.subject:read mail:user_mailbox.message.body:read")

FAKE_LARK = r'''#!/usr/bin/env python3
import json, os, sys
argv = sys.argv[1:]
log = os.environ.get("FAKE_LARK_LOG")
if log:
    with open(log, "a") as f:
        f.write(json.dumps(argv) + "\n")
profile = argv[argv.index("--profile") + 1] if "--profile" in argv else ""
args = [a for i, a in enumerate(argv) if a not in ("--profile", "--as") and argv[i - 1] not in ("--profile", "--as")]
def ok(data):
    print(json.dumps({"ok": True, "data": data})); sys.exit(0)
def fail(kind, msg, sub=""):
    print(json.dumps({"ok": False, "error": {"type": kind, "subtype": sub, "message": msg}})); sys.exit(1)
if args == ["--version"]:
    print("lark-cli version 1.0.100"); sys.exit(0)
if args[:3] == ["config", "init", "--new"]:
    brand = args[args.index("--brand") + 1]
    domain = "larksuite.com" if brand == "lark" else "feishu.cn"
    if os.environ.get("FAKE_LARK_MODE") == "wrong-setup-origin":
        domain = "example.test"
    print(f"  https://open.{domain}/page/openclaw?flow=fixture", file=sys.stderr)
    sys.exit(0)
if args == ["profile", "list"]:
    print(json.dumps([
        {"name": "cn-corp", "brand": "feishu", "user": "张三", "active": True},
        {"name": "global-corp", "brand": "lark", "user": "zhang"},
        {"name": "bot-only", "brand": "feishu"},
    ])); sys.exit(0)
if args == ["auth", "status"]:
    scope = os.environ["FAKE_LARK_SCOPES"] if profile == "global-corp" else "im:message"
    user = {"status": "ready", "available": True, "scope": scope} if profile != "bot-only" else {}
    print(json.dumps({"brand": "x", "identities": {"user": user}})); sys.exit(0)
if args[:2] == ["auth", "login"]:
    if "--no-wait" in args:
        print(json.dumps({"device_code": "dev-123", "expires_in": 600,
                          "verification_url": "https://accounts.larksuite.com/oauth/v1/device/verify?user_code=AB"}))
    sys.exit(0)
if os.environ.get("FAKE_LARK_MODE") == "expired":
    fail("authorization", "missing required scope(s)", "missing_scope")
if os.environ.get("FAKE_LARK_MODE") == "token_missing":
    fail("authentication", "need_user_authorization", "token_missing")
if args[:3] == ["mail", "user_mailboxes", "profile"] and os.environ.get("FAKE_LARK_MODE") == "nomail":
    ok({"primary_email_address": "", "not_found_reason": "mailbox address not found"})
if args[:3] == ["mail", "user_mailboxes", "profile"]:
    ok({"primary_email_address": "Zhang@Corp.example" if profile == "global-corp" else "li@cn.example"})
if args[:2] == ["mail", "+triage"]:
    flt = json.loads(args[args.index("--filter") + 1])
    msgs = [{"message_id": "m1", "date": "Mon, 07 Dec 2026 09:00:00 +0800", "from": "GitHub <noreply@github.com>",
             "subject": "Your code 482913", "labels": "INBOX,UNREAD"},
            {"message_id": "m2", "date": "Sun, 06 Dec 2026 09:00:00 +0800", "from": "Li <li@corp.example>",
             "subject": "周报", "labels": "INBOX"}]
    if flt.get("is_unread"):
        msgs = msgs[:1]
    print(json.dumps({"messages": msgs, "count": len(msgs), "has_more": False})); sys.exit(0)
if args[:2] == ["mail", "+message"]:
    ok({"message_id": args[args.index("--message-id") + 1], "subject": "Your code 482913",
        "head_from": {"mail_address": "noreply@github.com", "name": "GitHub"},
        "to": [{"mail_address": "zhang@corp.example", "name": "Zhang"}], "cc": [],
        "date": "Mon, 07 Dec 2026 09:00:00 +0800", "body_plain_text": "Your code is 482913",
        "body_html": "<p>Your code is <b>482913</b></p>"})
if args[:2] == ["mail", "+message-modify"]:
    ok({"updated": 1})
if args[:2] == ["mail", "+send"]:
    if "--confirm-send" not in args:
        ok({"draft_id": "d1"})
    ok({"message_id": "sent-1", "thread_id": "t1"})
fail("validation", "unknown command " + " ".join(args))
'''


class LarkMailTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.bin = root / "lark-cli"
        self.bin.write_text(FAKE_LARK)
        self.bin.chmod(self.bin.stat().st_mode | stat.S_IXUSR)
        self.log = root / "calls.log"
        self.config = root / "lark.json"
        self.env = patch.dict(os.environ, {"WICKET_LARK_BIN": str(self.bin), "WICKET_LARK_CONFIG": str(self.config),
                                           "FAKE_LARK_LOG": str(self.log), "FAKE_LARK_SCOPES": READ_SCOPES,
                                           "FAKE_LARK_MODE": "ok", "WICKET_CHANNELS": "lark"})
        self.env.start()
        self.mc = load_module()

    def tearDown(self):
        self.env.stop()
        self.tmp.cleanup()

    def calls(self):
        return [json.loads(line) for line in self.log.read_text().splitlines()] if self.log.exists() else []

    def connect(self, profile="global-corp"):
        return self.mc.lark_connect(profile)

    def test_new_connections_are_named_independently_and_keep_existing_mailbox(self):
        self.connect()
        original = self.config.read_bytes()
        first = self.mc.lark_setup("feishu")
        second = self.mc.lark_setup("lark")
        self.assertRegex(first["profile"], r"^wicket-feishu-[a-f0-9]{32}$")
        self.assertRegex(second["profile"], r"^wicket-lark-[a-f0-9]{32}$")
        self.assertEqual(first["url"], "https://open.feishu.cn/page/openclaw?flow=fixture")
        self.assertEqual(second["url"], "https://open.larksuite.com/page/openclaw?flow=fixture")
        self.assertIn(["config", "init", "--new", "--brand", "lark", "--name", second["profile"]], self.calls())
        self.assertEqual(self.config.read_bytes(), original)

    def test_new_connection_rejects_nonofficial_setup_url(self):
        with patch.dict(os.environ, {"FAKE_LARK_MODE": "wrong-setup-origin"}):
            with self.assertRaises(self.mc.WicketError):
                self.mc.lark_setup("lark")

    def test_dismiss_suggestion_is_local_reversible_and_keeps_connected_mailbox(self):
        self.connect()
        before_calls = self.calls()
        self.assertTrue(self.mc.lark_visibility("cn-corp", show=False)["dismissed"])
        self.assertEqual(self.calls(), before_calls)
        rows = {p["profile"]: p for p in self.mc.lark_status()["profiles"]}
        self.assertTrue(rows["cn-corp"]["dismissed"])
        self.assertTrue(rows["global-corp"]["connected"])
        with self.assertRaises(self.mc.WicketError):
            self.mc.lark_visibility("global-corp", show=False)
        self.mc.lark_visibility("cn-corp", show=True)
        self.assertNotIn("cn-corp", self.mc.lark_state()["profiles"])

    def test_status_tells_feishu_and_lark_apart(self):
        st = self.mc.lark_status()
        self.assertTrue(st["installed"])
        self.assertEqual(st["version"], "1.0.100")
        rows = {p["profile"]: p for p in st["profiles"]}
        self.assertEqual((rows["cn-corp"]["brand"], rows["cn-corp"]["label"]), ("feishu", "飞书邮箱"))
        self.assertEqual((rows["global-corp"]["brand"], rows["global-corp"]["label"]), ("lark", "Lark Mail"))
        self.assertTrue(rows["global-corp"]["mail_ready"])
        self.assertFalse(rows["cn-corp"]["mail_ready"])  # 登录了，但没授权邮箱
        self.assertTrue(rows["cn-corp"]["missing_scopes"])
        self.assertFalse(rows["bot-only"]["has_user"])

    def test_not_listed_until_connected_then_named_by_brand(self):
        self.assertEqual(self.mc.lark_accounts(), [])
        out = self.connect()
        self.assertEqual((out["email"], out["brand"], out["label"]), ("zhang@corp.example", "lark", "Lark Mail"))
        accs = self.mc.collect_accounts()
        self.assertEqual([(a["key"], a["channel"], a["provider"], a["display"]) for a in accs],
                         [("zhang@corp.example", "lark", "lark", "Lark Mail")])
        self.assertEqual(oct(self.config.stat().st_mode & 0o777), "0o600")
        self.assertNotIn("token", self.config.read_text())

    def test_feishu_profile_is_labelled_feishu(self):
        self.connect("cn-corp")
        acc = self.mc.lark_accounts()[0]
        self.assertEqual((acc["provider"], acc["display"], acc["server"]), ("feishu", "飞书邮箱", "open.feishu.cn"))

    def test_list_read_codes_and_every_call_names_its_profile(self):
        self.connect()
        acc = self.mc.lark_accounts()[0]
        rows = self.mc.lark_list(acc, "INBOX", 10)
        self.assertEqual([(r["uid"], r["read"]) for r in rows], [("m1", False), ("m2", True)])
        self.assertEqual(rows[1]["sender"], "Li <li@corp.example>")
        mail = self.mc.lark_read(acc, "m1")
        self.assertEqual((mail["sender"], mail["to"], mail["codes"]), ("GitHub <noreply@github.com>", "zhang@corp.example", ["482913"]))
        mail_calls = [c for c in self.calls() if c[0] == "mail"]
        self.assertTrue(mail_calls)
        for c in mail_calls:
            self.assertEqual(c[c.index("--profile") + 1], "global-corp")
            self.assertEqual(c[c.index("--as") + 1], "user")

    def test_display_uses_live_personal_alias_only(self):
        primary = "login@example.org"
        main = {"email_type": "USER_PRIMARY", "email_address": primary}
        alias = {"email_type": "USER_ALIAS", "email_address": "Other@brand.example"}
        private = {**alias, "email_address": "no@example.org", "is_selectable_in_lark_mail_client": False}
        group = {"email_type": "GROUP", "email_address": "group@example.org"}
        for rows, expected in [([main, private, group, alias], "other@brand.example"),
                               ([main, alias, {**alias, "email_address": "more@example.org"}], primary),
                               ([main], primary), ([alias], primary), ([], primary)]:
            with patch.object(self.mc, "run_lark", return_value={"sendable_addresses": rows}):
                self.assertEqual(self.mc.lark_addresses("global-corp", primary)["display_email"], expected)
        with patch.object(self.mc, "run_lark", side_effect=self.mc.WicketError("offline")):
            self.assertEqual(self.mc.lark_addresses("global-corp", primary)["display_email"], primary)

    def test_accounts_ignore_manual_override_and_refresh_without_changing_login(self):
        from argparse import Namespace
        self.connect()
        state = self.mc.lark_state()
        state["profiles"]["global-corp"]["display_email"] = "stale@example.org"
        self.mc._save_lark_state(state)
        for alias in ["other@example.org", "new@example.org"]:
            rows = [{"email_type": "USER_PRIMARY", "email_address": "zhang@corp.example"},
                    {"email_type": "USER_ALIAS", "email_address": alias}]
            with patch.object(self.mc, "run_lark", return_value={"sendable_addresses": rows}), patch("builtins.print") as output:
                self.mc.cmd_accounts(Namespace(json=True))
                account = json.loads(output.call_args.args[0])[0]
            self.assertEqual(account["display_email"], alias)
            self.assertEqual(account["email"], "zhang@corp.example")
            self.assertEqual(account["key"], account["email"])

    def test_local_accounts_do_not_start_mail_or_contact_providers(self):
        self.connect()
        primary = "zhang@corp.example"
        alias = "alias@example.org"
        rows = [{"email_type": "USER_PRIMARY", "email_address": primary},
                {"email_type": "USER_ALIAS", "email_address": alias}]
        original = self.config.read_bytes()
        parser = self.mc.build_parser()

        def accounts(*flags):
            args = parser.parse_args(["accounts", "--json", *flags])
            with patch("builtins.print") as output:
                args.func(args)
                return json.loads(output.call_args.args[0])[0]

        with patch.object(self.mc, "run_lark", return_value={"sendable_addresses": rows}) as live:
            self.assertEqual(accounts("--local-only")["display_email"], primary)
            live.assert_not_called()
            self.assertEqual(accounts()["display_email"], alias)
            live.assert_called_once()
        cache = self.mc._lark_alias_cache("global-corp", primary)
        self.assertEqual(cache.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.config.read_bytes(), original)
        with patch.dict(os.environ, {"WICKET_CHANNELS": "mail,agently,lark"}), \
                patch.object(self.mc, "agently_bin", return_value="agently"), \
                patch.object(self.mc, "agently_state", return_value={}), \
                patch.object(self.mc, "agently_refresh", side_effect=AssertionError), \
                patch.object(self.mc, "apple_accounts", side_effect=AssertionError), \
                patch.object(self.mc, "run_lark", side_effect=AssertionError):
            self.assertEqual(accounts("--local-only")["display_email"], alias)
            for profile, email in [("other", primary), ("global-corp", "changed@example.org")]:
                self.assertEqual(self.mc.lark_addresses(profile, email, local_only=True)["display_email"], email)
            cache.write_text("{")
            self.assertEqual(accounts("--local-only")["display_email"], primary)

    def test_attachment_download_ignores_inline_and_preserves_existing_files(self):
        from io import BytesIO
        self.connect()
        acc = self.mc.lark_accounts()[0]
        data = {"attachments": [{"id": "logo", "is_inline": True}, {"id": "doc", "filename": "../a.pdf"}]}
        links = {"download_urls": [{"attachment_id": "doc", "download_url": "https://example.org/file"}]}
        with patch.object(self.mc, "run_lark", side_effect=[data, links, links]), patch.object(Path, "home", return_value=self.config.parent):
            mail = self.mc.lark_read(acc, "m1")
            self.assertEqual([a["id"] for a in mail["attachments"]], ["doc"])
            for body in (b"one", b"two"):
                stream = BytesIO(body)
                stream.headers = {}
                with patch.object(self.mc, "urlopen", return_value=stream):
                    self.mc.save_lark_attachment(acc, mail, "doc")
            files = (self.config.parent / "Downloads").glob("*.pdf")
            self.assertEqual(sorted(f.read_bytes() for f in files), [b"one", b"two"])

    def test_connected_mailbox_takes_priority_over_discovered_browser_profile(self):
        self.connect()
        email = self.mc.lark_accounts()[0]["email"]
        with patch.dict(os.environ, {"WICKET_CHANNELS": "web,lark"}), patch.object(
                self.mc, "chrome_accounts", return_value=[{"email": email, "profile": "Default"}]):
            accounts = self.mc.collect_accounts()
            self.assertEqual([(a["channel"], a["chrome_profile"]) for a in accounts], [("lark", "Default")])

    def test_folder_and_search_map_to_filters(self):
        self.connect()
        acc = self.mc.lark_accounts()[0]
        self.mc.lark_list(acc, "sent", 5, "周报", "subject")
        self.mc.lark_list(acc, "INBOX", 5, "li@corp.example", "sender")
        filters = [json.loads(c[c.index("--filter") + 1]) for c in self.calls() if "+triage" in c]
        self.assertEqual(filters[-2], {"folder_id": "SENT", "subject": "周报"})
        self.assertEqual(filters[-1], {"folder_id": "INBOX", "from": ["li@corp.example"]})

    def test_stats_and_mark(self):
        self.connect()
        acc = self.mc.lark_accounts()[0]
        self.assertEqual(self.mc.lark_stats(acc)["unread"], 1)
        self.mc.lark_mark(acc, "m1", True)
        last = self.calls()[-1]
        self.assertIn("--remove-label-ids", last)
        self.assertIn("UNREAD", last)

    def test_send_is_really_sent_not_left_as_draft(self):
        self.connect()
        acc = self.mc.lark_accounts()[0]
        self.mc.lark_send(acc, "a@x.com, b@y.com", "c@z.com", "Hi", "hello")
        last = self.calls()[-1]
        self.assertIn("--confirm-send", last)
        self.assertEqual([last[i + 1] for i, a in enumerate(last) if a == "--to"], ["a@x.com", "b@y.com"])

    def test_send_passes_attachments_as_relative_paths(self):
        self.connect()
        acc = self.mc.lark_accounts()[0]
        self.mc.lark_send(acc, "a@x.com", None, "Hi", "hello", [{"name": "报价.pdf", "data": b"x"}])
        last = self.calls()[-1]
        self.assertEqual(last[last.index("--attach") + 1], "./0/报价.pdf")

    def test_expired_login_says_reauthorize(self):
        self.connect()
        acc = self.mc.lark_accounts()[0]
        os.environ["FAKE_LARK_MODE"] = "expired"
        with self.assertRaises(self.mc.WicketError) as ctx:
            self.mc.lark_list(acc)
        self.assertEqual(str(ctx.exception), self.mc.LARK_LOGIN_EXPIRED)

    def test_missing_token_also_says_reauthorize_and_marks_login(self):
        # lark-cli 1.0.x：钥匙串里没令牌时报 authentication / token_missing，界面要据此给重新授权
        self.connect()
        acc = self.mc.lark_accounts()[0]
        os.environ["FAKE_LARK_MODE"] = "token_missing"
        with self.assertRaises(self.mc.WicketError) as ctx:
            self.mc.lark_list(acc)
        self.assertEqual(str(ctx.exception), self.mc.LARK_LOGIN_EXPIRED)
        self.assertEqual(self.mc.account_error(acc, ctx.exception).get("reason"), "login")

    def test_resolve_account_by_display_alias(self):
        accs = [{"key": "me@corp.example", "email": "me@corp.example",
                 "display_email": "me@alias.example", "send_as_aliases": ["me@alias.example"]}]
        self.assertEqual(self.mc.resolve_account(accs, "Me@Alias.example")["key"], "me@corp.example")
        self.assertEqual(self.mc.resolve_account(accs, "me@corp.example")["key"], "me@corp.example")

    def test_login_asks_only_mail_scopes_and_returns_link(self):
        out = self.mc.lark_login("global-corp")
        self.assertTrue(out["url"].startswith("https://accounts.larksuite.com/"))
        start = next(c for c in self.calls() if "--no-wait" in c)
        scopes = start[start.index("--scope") + 1].split()
        self.assertTrue(scopes and all(s.startswith("mail:") for s in scopes))

    def test_no_mailbox_is_remembered_for_guidance_then_cleared(self):
        os.environ["FAKE_LARK_MODE"] = "nomail"
        with self.assertRaises(self.mc.WicketError) as ctx:
            self.connect()
        self.assertIn("管理员", str(ctx.exception))
        row = {p["profile"]: p for p in self.mc.lark_status()["profiles"]}["global-corp"]
        self.assertTrue(row["no_mailbox"])
        self.assertEqual(row["links"]["admin"], "https://www.larksuite.com/admin")
        self.assertEqual(self.mc.lark_accounts(), [])
        os.environ["FAKE_LARK_MODE"] = "ok"  # 管理员开通了，重新检测
        self.connect()
        row = {p["profile"]: p for p in self.mc.lark_status()["profiles"]}["global-corp"]
        self.assertFalse(row["no_mailbox"])
        self.assertTrue(row["connected"])

    def test_pending_admin_review_read_from_login_output(self):
        self.config.parent.mkdir(parents=True, exist_ok=True)
        (self.config.parent / "lark-login-cn-corp.log").write_text(
            "本次已成功授权：\n  mail:user_mailbox:readonly\n[待审核，通过后用户需重新授权] 以下权限正在等待管理员审核："
            "mail:user_mailbox.message:readonly。详细审核信息可查看：https://open.feishu.cn/app/cli_x/version/123\n")
        row = {p["profile"]: p for p in self.mc.lark_status()["profiles"]}["cn-corp"]
        self.assertTrue(row["pending_review"])
        self.assertEqual(row["review_url"], "https://open.feishu.cn/app/cli_x/version/123")
        self.assertEqual(row["links"]["admin"], "https://www.feishu.cn/admin")

    def test_bad_profile_name_rejected(self):
        for bad in ("", "../x", "a b", "--as"):
            with self.assertRaises(self.mc.WicketError):
                self.mc.lark_connect(bad)

    def test_hide_keeps_login_and_drops_from_list(self):
        self.connect()
        self.mc.lark_disconnect("global-corp")
        self.assertEqual(self.mc.lark_accounts(), [])
        self.assertFalse(any(c[:2] == ["auth", "logout"] for c in self.calls()))

    def test_missing_cli_hides_channel(self):
        os.environ["WICKET_LARK_BIN"] = ""
        self.assertEqual(self.mc.lark_accounts(), [])
        self.assertFalse(self.mc.lark_status()["installed"])


if __name__ == "__main__":
    unittest.main()
