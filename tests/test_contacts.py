"""wicket-contacts：本机通讯录的增删改查与校验。"""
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

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "wicket-contacts"


def load_contacts():
    loader = importlib.machinery.SourceFileLoader("wicket_contacts_under_test", str(SCRIPT))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


C = load_contacts()


class ContactsCliTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "contacts.json"
        self.env = patch.dict(os.environ, {"WICKET_CONTACTS_CONFIG": str(self.path)})
        self.env.start()

    def tearDown(self):
        self.env.stop()
        self.tmp.cleanup()

    def cli(self, *args, stdin=""):
        out, err = io.StringIO(), io.StringIO()
        with patch("sys.stdin", io.StringIO(stdin)), redirect_stdout(out), redirect_stderr(err):
            code = C.main(list(args))
        return code, (json.loads(out.getvalue()) if out.getvalue().strip() else None), err.getvalue()

    def ok(self, *args, stdin=""):
        code, data, err = self.cli(*args, stdin=stdin)
        self.assertEqual(code, 0, err)
        return data

    def add(self, **fields):
        return self.ok("add", "--json", stdin=json.dumps(fields))["contact"]

    def test_add_normalizes_and_stores_privately(self):
        c = self.add(name="张三", emails=["Zhang San <ZS@Example.com>", "zs@example.com", "z2@example.org"],
                     phone="+86 138-0000-0000", wechat="zhang_san", company="某公司", note="周五见")
        self.assertTrue(c["id"].startswith("c_"))
        self.assertEqual(c["emails"], ["zs@example.com", "z2@example.org"])
        self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600)
        listed = self.ok("list", "--json")
        self.assertEqual(listed["total"], 1)
        self.assertEqual(listed["contacts"][0]["wechat"], "zhang_san")

    def test_lookup_tells_which_addresses_are_saved(self):
        c = self.add(name="李雷", emails=["lilei@example.com"])
        found = self.ok("lookup", "--json", "--email", "LiLei@example.com, 韩梅梅 <hmm@example.com>")["found"]
        self.assertEqual(found["lilei@example.com"]["id"], c["id"])
        self.assertIsNone(found["hmm@example.com"])

    def test_search_covers_phone_and_wechat(self):
        self.add(name="王五", emails=["w5@example.com"], phone="13900000000")
        self.add(name="赵六", wechat="zhao_liu")
        self.assertEqual([c["name"] for c in self.ok("list", "--json", "--query", "1390")["contacts"]], ["王五"])
        self.assertEqual([c["name"] for c in self.ok("list", "--json", "--query", "ZHAO")["contacts"]], ["赵六"])

    def test_one_address_belongs_to_one_contact(self):
        self.add(name="甲", emails=["a@example.com"])
        code, _, err = self.cli("add", "--json", stdin=json.dumps({"name": "乙", "emails": ["A@example.com"]}))
        self.assertEqual(code, 2)
        self.assertIn("已经在联系人「甲」里", err)

    def test_update_and_remove(self):
        c = self.add(name="小明", emails=["xm@example.com"])
        u = self.ok("update", "--json", "--id", c["id"], stdin=json.dumps({"phone": "123456", "emails": ["xm@example.com", "xm2@example.com"]}))["contact"]
        self.assertEqual((u["name"], u["phone"], len(u["emails"])), ("小明", "123456", 2))
        self.ok("remove", "--json", "--id", c["id"])
        self.assertEqual(self.ok("list", "--json")["total"], 0)
        code, _, err = self.cli("remove", "--json", "--id", c["id"])
        self.assertEqual(code, 2)

    def test_rejects_bad_input(self):
        for bad in ({}, {"emails": ["not-an-email"]}, {"name": "x", "phone": "call me"},
                    {"name": "x", "wechat": "带 空格"}, {"name": "x" * 81}):
            code, _, err = self.cli("add", "--json", stdin=json.dumps(bad))
            self.assertEqual(code, 2, bad)
        code, _, err = self.cli("add", "--json", stdin="not json")
        self.assertEqual(code, 2)

    # ---------- 从邮件里找常用联系人 ----------

    def test_split_helpers(self):
        self.assertEqual(C.split_display('"Li, Si" <LS@X.com>'), ("Li, Si", "ls@x.com"))
        self.assertEqual(C.split_display("a@b.com"), ("", "a@b.com"))
        self.assertEqual(C.split_list('"Li, Si" <ls@x.com>, b@y.com'), ['"Li, Si" <ls@x.com>', "b@y.com"])
        self.assertEqual(C.sent_folder(["INBOX", "草稿箱", "已发送"]), "已发送")
        self.assertEqual(C.sent_folder(["INBOX", "[Gmail]/已发邮件"]), "[Gmail]/已发邮件")
        self.assertEqual(C.sent_folder(["INBOX", "Sent Messages"]), "Sent Messages")
        self.assertIsNone(C.sent_folder(["INBOX", "Drafts"]))

    def test_tally_ranks_people_i_wrote_to_and_drops_bulk_and_self(self):
        scans = [{
            "sent_folder": "已发送",
            "rows": [
                {"folder": "已发送", "sender": "me@163.com", "to": "王五 <wang@corp.com>, zhao@corp.com", "date": "2026-12-01"},
                {"folder": "已发送", "sender": "me@163.com", "to": "wang@corp.com", "date": "2026-12-03"},
                {"folder": "INBOX", "sender": "王五 <Wang@Corp.com>", "date": "2026-12-02"},
                *[{"folder": "INBOX", "sender": "GitLab <gitlab@mg.gitlab.com>", "date": "2026-12-0%d" % i} for i in range(1, 6)],
                *[{"folder": "INBOX", "sender": "noreply@github.com", "date": "2026-12-01"} for _ in range(4)],
                *[{"folder": "INBOX", "sender": "钱七 <qian@friend.cn>", "date": "2026-11-2%d" % i} for i in range(3)],
                {"folder": "INBOX", "sender": "me@163.com", "date": "2026-12-01"},
            ],
        }]
        people = {p["email"]: p for p in C.tally(scans, {"me@163.com"})}
        self.assertNotIn("me@163.com", people)
        self.assertNotIn("noreply@github.com", people)
        wang = people["wang@corp.com"]
        self.assertEqual((wang["sent"], wang["received"], wang["name"]), (2, 1, "王五"))
        self.assertEqual(wang["last"], "2026-12-03")
        self.assertTrue(wang["recommended"])
        self.assertTrue(people["zhao@corp.com"]["recommended"])  # 发过一封也算
        self.assertTrue(people["qian@friend.cn"]["recommended"])  # 来信 3 封、有名字、不是群发域
        self.assertFalse(people["gitlab@mg.gitlab.com"]["recommended"])  # 群发子域来信再多也不预选
        self.assertEqual(next(iter(people)), "wang@corp.com")  # 发得最多的排最前

    def test_discover_scans_inbox_and_sent_and_skips_saved(self):
        self.add(name="已存", emails=["zhao@corp.com"])
        calls = []

        def fake(args, timeout=90):
            calls.append(args)
            if args[0] == "accounts":
                return json.dumps([{"key": "me@163.com", "channel": "imap"}, {"key": "x@web.com", "channel": "web"}])
            if args[0] == "folders":
                return "INBOX\n草稿箱\n已发送\n"
            if args[:5] == ["list", "--account", "me@163.com", "--folder", "INBOX"]:
                return json.dumps([{"folder": "INBOX", "sender": "王五 <wang@corp.com>", "date": "d"}])
            if args[:5] == ["list", "--account", "me@163.com", "--folder", "已发送"]:
                return json.dumps([{"folder": "已发送", "sender": "Me <me@163.com>", "to": "zhao@corp.com, wang@corp.com", "date": "d"}])
            raise AssertionError(args)

        with patch.object(C, "_wicket", side_effect=fake):
            out = self.ok("discover", "--json")
        self.assertEqual([c["email"] for c in out["candidates"]], ["wang@corp.com"])
        self.assertEqual(out["saved_already"], 1)
        self.assertEqual(out["skipped"][0]["account"], "x@web.com")
        self.assertEqual(out["scanned"][0]["sent_folder"], "已发送")
        self.assertFalse(any(a[0] == "list" and "x@web.com" in a for a in calls))  # 网页版账号不扫

    def test_discover_reports_failing_account_without_failing_all(self):
        def fake(args, timeout=90):
            if args[0] == "accounts":
                return json.dumps([{"key": "a@x.com", "channel": "imap"}, {"key": "b@x.com", "channel": "agently"}])
            if "a@x.com" in args:
                raise C.ContactsError("错误: 登录失败")
            return json.dumps([{"folder": "INBOX", "sender": "Bob <bob@y.com>", "date": "d"}])

        with patch.object(C, "_wicket", side_effect=fake):
            out = self.ok("discover", "--json")
        self.assertEqual(out["errors"], [{"account": "a@x.com", "error": "错误: 登录失败"}])
        self.assertEqual([c["email"] for c in out["candidates"]], ["bob@y.com"])

    def test_import_adds_new_and_skips_saved(self):
        self.add(name="甲", emails=["a@x.com"])
        out = self.ok("import", "--json", stdin=json.dumps({"contacts": [
            {"name": "甲二", "emails": ["a@x.com"]},
            {"name": "乙", "emails": ["B@x.com"]},
            {"name": "丙", "emails": ["not-an-email"]},
        ]}))
        self.assertEqual([c["emails"] for c in out["added"]], [["b@x.com"]])
        self.assertEqual(len(out["skipped"]), 2)
        self.assertEqual(self.ok("list", "--json")["total"], 2)
        code, _, _ = self.cli("import", "--json", stdin=json.dumps({"contacts": []}))
        self.assertEqual(code, 2)

    def test_main_cli_dispatches_contacts(self):
        from test_wicket import load_module
        mc = load_module()
        with patch.object(mc.os, "execv", side_effect=SystemExit(0)) as execv, self.assertRaises(SystemExit):
            mc.main(["contacts", "list", "--json"])
        self.assertTrue(str(execv.call_args.args[1][1]).endswith("wicket-contacts"))


if __name__ == "__main__":
    unittest.main()


PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 24


class SenderLogoTests(ContactsCliTests):
    """contacts logos：只从对方官网取、存本机 600、取不到的 7 天内不再试、不接受内网域名。"""

    def setUp(self):
        super().setUp()
        real = C._totp()
        self.fetched = []

        def fetch(site, insecure=False):
            self.fetched.append(site)
            if "github.com" in site:
                return PNG
            raise real.TotpError("没有图标")

        self.stub = type("T", (), {"sniff_image": staticmethod(real.sniff_image), "ICON_MAX": real.ICON_MAX,
                                   "ICON_MIME": real.ICON_MIME, "fetch_site_icon": staticmethod(fetch)})
        self.patch = patch.object(C, "_totp", lambda: self.stub)
        self.patch.start()

    def tearDown(self):
        self.patch.stop()
        super().tearDown()

    def test_fetches_from_official_site_and_caches(self):
        out = self.ok("logos", "--json", "--domain", "github.com,nologo.io")["logos"]
        self.assertTrue(out["github.com"].startswith("data:image/png;base64,"))
        self.assertIsNone(out["nologo.io"])
        self.assertEqual([u for u in self.fetched if "github" in u], ["https://github.com/"])
        # 没图标的站把文档 / 帮助 / 客服 / 博客站都试过一遍才算取不到
        self.assertEqual([u for u in self.fetched if "nologo" in u],
                         ["https://nologo.io/", "https://docs.nologo.io/", "https://help.nologo.io/",
                          "https://support.nologo.io/", "https://blog.nologo.io/"])
        f = Path(self.tmp.name) / "sender-logos" / "github.com.png"
        self.assertEqual(stat.S_IMODE(f.stat().st_mode), 0o600)
        self.fetched.clear()
        again = self.ok("logos", "--json", "--domain", "github.com,nologo.io")["logos"]
        self.assertEqual(self.fetched, [])  # 有缓存的直接给，取不到的 7 天内不再试
        self.assertEqual(again["github.com"], out["github.com"])
        self.assertIsNone(again["nologo.io"])

    def test_blocked_homepage_falls_back_to_docs_site(self):
        real_fetch = self.stub.fetch_site_icon

        def fetch(site, insecure=False):
            self.fetched.append(site)
            if site == "https://docs.npmjs.com/":
                return PNG
            raise RuntimeError("403")

        self.stub.fetch_site_icon = staticmethod(fetch)
        try:
            out = self.ok("logos", "--json", "--domain", "npmjs.com")["logos"]
        finally:
            self.stub.fetch_site_icon = real_fetch
        self.assertTrue(out["npmjs.com"].startswith("data:image/png;base64,"))
        self.assertEqual(self.fetched, ["https://npmjs.com/", "https://docs.npmjs.com/"])

    def test_misses_from_older_rules_are_retried(self):
        d = Path(self.tmp.name) / "sender-logos"
        d.mkdir()
        (d / "misses.json").write_text(json.dumps({"github.com": 9999999999}))  # 旧格式：平铺的 域名 → 时间
        out = self.ok("logos", "--json", "--domain", "github.com")["logos"]
        self.assertIsNotNone(out["github.com"])
        self.assertEqual(json.loads((d / "misses.json").read_text())["v"], C.LOGO_MISSES_VERSION)

    def test_cached_only_never_goes_online(self):
        out = self.ok("logos", "--json", "--cached", "--domain", "github.com")["logos"]
        self.assertIsNone(out["github.com"])
        self.assertEqual(self.fetched, [])

    def test_rejects_local_and_malformed_hosts(self):
        for bad in ("localhost", "printer.local", "10.0.0.1", "a/b.com", "x.internal"):
            code, _, err = self.cli("logos", "--json", "--domain", bad)
            self.assertEqual(code, 2, bad)
            self.assertIn("不是一个能取图标的域名", err)
        self.assertEqual(self.fetched, [])


CASES = json.loads((Path(__file__).resolve().parent / "fixtures" / "sender-rules-cases.json").read_text())


class SenderRulesTests(unittest.TestCase):
    """发件人名单：默认 + 本机 .d 追加、坏条目跳过并报错、匹配规则与前端共用一份用例。"""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.env = patch.dict(os.environ, {"WICKET_CONTACTS_CONFIG": str(Path(self.tmp.name) / "contacts.json")})
        self.env.start()
        C._RULES = None

    def tearDown(self):
        C._RULES = None
        self.env.stop()
        self.tmp.cleanup()

    def test_shared_cases_match_frontend(self):
        for local, want in CASES["system_local"].items():
            self.assertEqual(C.is_system_local(local), want, local)
        for host, want in CASES["bulk_host"].items():
            self.assertEqual(C.is_bulk_host(host), want, host)

    def test_default_file_is_complete_and_clean(self):
        r = C.sender_rules()
        self.assertEqual(r["errors"], [])
        self.assertIn("gmail.com", r["personal_domains"])
        self.assertEqual(r["logo_min_messages"], 3)

    def test_local_dropin_appends_and_overrides_threshold(self):
        d = C.rules_dir()
        d.mkdir(parents=True)
        (d / "corp.json").write_text(json.dumps({"personal_domains": ["corp-mail.cn", "gmail.com"],
                                                 "system_local_parts": ["ops-bot"], "logo_min_messages": 5}))
        r = C.sender_rules()
        self.assertEqual(r["personal_domains"].count("gmail.com"), 1)
        self.assertIn("corp-mail.cn", r["personal_domains"])
        self.assertEqual(r["logo_min_messages"], 5)
        self.assertEqual(len(r["sources"]), 2)
        self.assertTrue(C.is_system_local("ops-bot"))

    def test_bad_entries_are_skipped_and_reported(self):
        d = C.rules_dir()
        d.mkdir(parents=True)
        (d / "a.json").write_text(json.dumps({"bulk_subdomains": ["ok", "bad label!"], "colour": "red",
                                              "logo_min_messages": 0}))
        (d / "b.json").write_text("{broken")
        r = C.sender_rules()
        self.assertIn("ok", r["bulk_subdomains"])
        self.assertNotIn("bad label!", r["bulk_subdomains"])
        self.assertEqual(r["logo_min_messages"], 3)
        msgs = " ".join(e["error"] for e in r["errors"])
        for bit in ("条目格式不对", "不认识的字段", "1–50", "读不了"):
            self.assertIn(bit, msgs)

    def test_cli_lists_merged_rules(self):
        out = io.StringIO()
        with redirect_stdout(out):
            self.assertEqual(C.main(["sender-rules", "--json"]), 0)
        data = json.loads(out.getvalue())
        self.assertIn("system_local_parts", data)
        self.assertEqual(data["errors"], [])
