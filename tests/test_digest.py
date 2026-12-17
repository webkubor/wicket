import base64
import hashlib
import hmac
import importlib.machinery
import importlib.util
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from datetime import datetime, timedelta
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]


def load(name, script):
    loader = importlib.machinery.SourceFileLoader(name, str(ROOT / "scripts" / script))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


D = load("wicket_digest_under_test", "wicket-digest")
FEISHU = "https://open.feishu.cn/open-apis/bot/v2/hook/abcdef12-3456"
WECOM = "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abcdef12-3456"


def iso(hours_ago):
    return (datetime.now().astimezone() - timedelta(hours=hours_ago)).isoformat(timespec="seconds")


ROWS = [
    {"account": "a@163.com", "uid": "1", "sender": "GitHub <noreply@github.com>", "subject": "你的验证码是 482913",
     "body": "验证码 482913", "date": iso(1)},
    {"account": "a@163.com", "uid": "2", "sender": "财务 <cw@corp.com>", "subject": "11 月发票已开", "body": "请查收",
     "date": iso(2)},
    {"account": "a@163.com", "uid": "3", "sender": "老板 <boss@corp.com>", "subject": "明天的会", "body": "十点",
     "date": iso(3)},
    {"account": "b@gmail.com", "uid": "9", "sender": "Ads <ads@spam.com>", "subject": "大促", "body": "",
     "date": iso(4)},
    {"account": "b@gmail.com", "uid": "8", "sender": "Friend <f@x.com>", "subject": "Re: 周末", "body": "去吗",
     "date": iso(5)},
    {"account": "b@gmail.com", "uid": "7", "sender": "Old <o@x.com>", "subject": "很久以前", "body": "",
     "date": iso(50)},
]


class DigestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.patch_env = mock.patch.dict(os.environ, {"WICKET_DIGEST_DIR": self.tmp.name,
                                                       "WICKET_DIGEST_NO_LAUNCHD": "1"})
        self.patch_env.start()
        self.keychain = {}
        self.posts = []
        self.responses = []
        self.rows = [dict(r) for r in ROWS]
        patches = [
            mock.patch.object(D, "keychain_write", lambda cid, payload, label: self.keychain.__setitem__(cid, payload)),
            mock.patch.object(D, "keychain_read", lambda cid: self.keychain[cid]),
            mock.patch.object(D, "keychain_delete", lambda cid: self.keychain.pop(cid, None)),
            mock.patch.object(D, "fetch_rows", lambda acc, limit: [r for r in self.rows
                                                                   if acc is None or r["account"] == acc]),
            mock.patch.object(D, "http_post", self.fake_post),
            mock.patch.object(D.time, "sleep", lambda s: None),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)

    def tearDown(self):
        self.patch_env.stop()
        self.tmp.cleanup()

    def fake_post(self, url, body):
        self.posts.append((url, body))
        if self.responses:
            status, resp = self.responses.pop(0)
        else:
            status, resp = 200, {"code": 0} if "feishu" in url else {"errcode": 0}
        return status, json.dumps(resp).encode()

    def cli(self, *args, stdin=""):
        out, err = io.StringIO(), io.StringIO()
        with mock.patch("sys.stdin", io.StringIO(stdin)), redirect_stdout(out), redirect_stderr(err):
            code = D.main(list(args))
        return code, (json.loads(out.getvalue()) if out.getvalue().strip() else None), err.getvalue()

    def ok(self, *args, stdin=""):
        code, data, err = self.cli(*args, stdin=stdin)
        self.assertEqual(code, 0, err)
        return data

    def add_channel(self, kind="feishu", **cred):
        url = FEISHU if kind == "feishu" else WECOM
        return self.ok("channel-add", "--json", "--type", kind, "--name", "群",
                       stdin=json.dumps({"url": url, **cred}))["channel"]

    def enable_push(self):
        self.ok("set", "--json", stdin=json.dumps({"push": {"enabled": True}}))


class ConfigTests(DigestCase):
    def test_defaults_and_partial_set(self):
        data = self.ok("config", "--json")
        self.assertEqual(data["config"]["triggers"]["daily"]["time"], "09:00")
        self.assertFalse(data["config"]["push"]["enabled"])
        self.assertEqual(data["skill"]["source"], "default")
        self.assertEqual({a["id"] for a in data["agents"]}, {"claude-code", "codex", "custom"})
        out = self.ok("set", "--json", stdin=json.dumps({"triggers": {"daily": {"enabled": True, "time": "08:30"}}}))
        daily = out["config"]["triggers"]["daily"]
        self.assertEqual((daily["enabled"], daily["time"], daily["push"]), (True, "08:30", True))
        self.assertEqual(oct(Path(self.tmp.name, "digest.json").stat().st_mode & 0o777), "0o600")

    def test_set_rejects_bad_values_without_writing(self):
        bad = [
            {"triggers": {"daily": {"time": "8:30"}}},
            {"push": {"enabled": "yes"}},
            {"window_hours": 0},
            {"nope": 1},
            {"channels": []},
            {"summarizer": {"mode": "magic"}},
            {"summarizer": {"mode": "agent", "agent": "custom", "command": " "}},
            {"triggers": {"daily": {"weekdays": [0, 8]}}},
            {"triggers": {"daily": {"weekdays": []}}},
            {"window_hours": True},
        ]
        for patch in bad:
            code, _, err = self.cli("set", "--json", stdin=json.dumps(patch))
            self.assertEqual(code, 2, patch)
            self.assertTrue(err.startswith("错误: "), err)
        self.assertFalse(Path(self.tmp.name, "digest.json").exists())

    def test_lists_are_trimmed_and_deduped(self):
        out = self.ok("set", "--json", stdin=json.dumps({"focus": {"keywords": [" 发票 ", "发票", ""]}}))
        self.assertEqual(out["config"]["focus"]["keywords"], ["发票"])


class ChannelTests(DigestCase):
    def test_add_keeps_url_out_of_config_and_output(self):
        ch = self.add_channel("feishu", secret="s3cret")
        self.assertTrue(ch["signed"])
        self.assertEqual(self.keychain[ch["id"]], {"url": FEISHU, "secret": "s3cret"})
        text = Path(self.tmp.name, "digest.json").read_text() + json.dumps(self.ok("config", "--json"))
        self.assertNotIn("hook/abcdef", text)
        self.assertNotIn("s3cret", text)

    def test_rejects_foreign_urls(self):
        for kind, url in [("feishu", "https://evil.com/open-apis/bot/v2/hook/abcdef12"),
                          ("feishu", WECOM), ("wecom", FEISHU),
                          ("wecom", "http://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abcdef12")]:
            code, _, err = self.cli("channel-add", "--json", "--type", kind, stdin=json.dumps({"url": url}))
            self.assertEqual(code, 2, url)
        self.assertEqual(self.keychain, {})

    def test_wecom_ignores_secret_update_and_remove(self):
        ch = self.add_channel("wecom", secret="x")
        self.assertFalse(ch["signed"])
        self.assertEqual(self.keychain[ch["id"]], {"url": WECOM})
        out = self.ok("channel-update", "--json", "--id", ch["id"], "--name", "新名字", "--enabled", "false")
        self.assertEqual((out["channel"]["name"], out["channel"]["enabled"]), ("新名字", False))
        self.ok("channel-remove", "--json", "--id", ch["id"])
        self.assertEqual(self.keychain, {})
        self.assertEqual(self.ok("config", "--json")["config"]["channels"], [])

    def test_feishu_sign_matches_platform_rule(self):
        ch = self.add_channel("feishu", secret="s3cret")
        self.ok("channel-test", "--json", "--id", ch["id"])
        url, body = self.posts[-1]
        self.assertEqual(url, FEISHU)
        key = f"{body['timestamp']}\ns3cret".encode()
        self.assertEqual(body["sign"], base64.b64encode(hmac.new(key, b"", hashlib.sha256).digest()).decode())
        self.assertEqual(body["msg_type"], "interactive")

    def test_http_200_with_biz_code_is_failure_and_not_retried(self):
        ch = self.add_channel("feishu")
        self.responses = [(200, {"code": 19024, "msg": "Key Words Not Found"})]
        code, _, err = self.cli("channel-test", "--json", "--id", ch["id"])
        self.assertEqual(code, 2)
        self.assertIn("19024", err)
        self.assertEqual(len(self.posts), 1)

    def test_rate_limit_is_retried(self):
        ch = self.add_channel("wecom")
        self.responses = [(200, {"errcode": 45009, "errmsg": "freq"}), (502, {}), (200, {"errcode": 0})]
        self.ok("channel-test", "--json", "--id", ch["id"])
        self.assertEqual(len(self.posts), 3)

    def test_wecom_markdown_is_cut_to_platform_limit(self):
        body = D.build_wecom("标题", "长" * 3000)
        self.assertLessEqual(len(body["markdown"]["content"].encode()), 4096)
        self.assertIn("已截断", body["markdown"]["content"])


class SummaryTests(DigestCase):
    def test_material_hides_codes_and_marks_focus(self):
        self.ok("set", "--json", stdin=json.dumps({"focus": {"vip_senders": ["boss@corp.com"],
                                                             "mute_senders": ["spam.com"]}}))
        m = self.ok("material", "--json")
        by_uid = {x["uid"]: x for x in m["messages"]}
        self.assertNotIn("7", by_uid)  # 超出时间窗
        self.assertNotIn("9", by_uid)  # 屏蔽
        self.assertEqual(m["muted"], 1)
        self.assertEqual((by_uid["1"]["kind"], by_uid["1"]["subject"], by_uid["1"]["snippet"]), ("code", "", ""))
        self.assertEqual(by_uid["2"]["focus"], ["发票"])
        self.assertEqual(by_uid["3"]["kind"], "focus")
        self.assertNotIn("482913", json.dumps(m, ensure_ascii=False))

    def test_builtin_digest_sections(self):
        d = self.ok("preview", "--json")["digest"]
        md = d["markdown"]
        self.assertIn("**重点（1）**", md)
        self.assertIn("11 月发票已开", md)
        self.assertIn("可能在等你回复", md)
        self.assertIn("验证码 1 封", md)
        self.assertNotIn("482913", md)
        self.assertEqual(d["stats"]["total"], 5)
        self.assertEqual(d["generated_by"], "builtin")

    def test_empty_window(self):
        self.rows = []
        self.assertEqual(self.ok("preview", "--json")["digest"]["markdown"], "过去 24 小时没有新邮件。")

    def test_agent_failure_falls_back_to_builtin(self):
        self.ok("set", "--json", stdin=json.dumps({"summarizer": {"mode": "agent", "agent": "custom",
                                                                  "command": "exit 3"}}))
        d = self.ok("preview", "--json")["digest"]
        self.assertEqual(d["generated_by"], "builtin")
        self.assertIn("退出码 3", d["note"])

    def test_custom_agent_gets_skill_and_material_on_stdin(self):
        self.ok("skill-set", "--json", stdin="只写一行：OK")
        self.ok("set", "--json", stdin=json.dumps({"summarizer": {"mode": "agent", "agent": "custom",
                                                                  "command": "grep -c '只写一行' >/dev/null && "
                                                                             "printf '```markdown\\n**重点** 一切正常\\n```'"}}))
        d = self.ok("preview", "--json")["digest"]
        self.assertEqual((d["generated_by"], d["markdown"]), ("custom", "**重点** 一切正常"))

    def test_skill_custom_and_reset(self):
        self.assertIn("mail-digest", self.ok("skill", "--json")["markdown"])
        self.ok("skill-set", "--json", stdin="# 我的版本")
        self.assertEqual(self.ok("skill", "--json")["source"], "custom")
        self.ok("skill-reset", "--json")
        self.assertEqual(self.ok("skill", "--json")["source"], "default")


class RunTests(DigestCase):
    def test_run_without_push_switch_only_archives(self):
        self.add_channel("feishu")
        out = self.ok("run", "--json")
        self.assertEqual(out["pushed"], [])
        self.assertEqual(out["push_skipped"], "推送总开关没开")
        self.assertEqual(self.posts, [])
        hist = self.ok("history", "--json")
        self.assertEqual(hist[0]["trigger"], "manual")
        self.assertTrue(Path(self.tmp.name, "digest", hist[0]["file"]).exists())

    def test_each_run_keeps_its_own_report_and_report_reads_it(self):
        self.ok("submit", "--json", "--agent", "codex", "--title", "第一份", stdin="**重点** 一")
        with mock.patch.object(D, "now", return_value=datetime(2030, 1, 2, 9, 0, 5).astimezone()):
            self.ok("submit", "--json", "--agent", "codex", "--title", "第二份", stdin="**重点** 二")
        hist = self.ok("history", "--json")
        self.assertNotEqual(hist[0]["file"], hist[1]["file"])
        self.assertRegex(hist[0]["file"], r"^reports/2030-01-02-090005\.md$")
        got = self.ok("report", "--json", "--file", hist[0]["file"])
        self.assertEqual((got["title"], got["markdown"]), ("第二份", "**重点** 二"))
        self.assertEqual(self.ok("report", "--json", "--file", hist[1]["file"])["markdown"], "**重点** 一")

    def test_report_refuses_paths_outside_reports(self):
        for bad in ("../config.json", "reports/../config.json", "/etc/passwd", "reports/x.txt", "history.jsonl"):
            code, _, err = self.cli("report", "--json", "--file", bad)
            self.assertNotEqual(code, 0, bad)
        code, _, err = self.cli("report", "--json", "--file", "reports/2020-01-01.md")
        self.assertNotEqual(code, 0)
        self.assertIn("不在", err)

    def test_run_pushes_enabled_channels_and_records_failures(self):
        a = self.add_channel("feishu")
        b = self.add_channel("wecom")
        c = self.add_channel("wecom")
        self.ok("channel-update", "--json", "--id", c["id"], "--enabled", "false")
        self.enable_push()
        self.responses = [(200, {"code": 0}), (200, {"errcode": 93000, "errmsg": "invalid webhook url"})]
        out = self.ok("run", "--json")
        self.assertEqual([(p["channel"], p["ok"]) for p in out["pushed"]], [(a["id"], True), (b["id"], False)])
        self.assertIn("93000", out["pushed"][1]["detail"])
        self.assertEqual(len(self.posts), 2)

    def test_per_trigger_push_switch(self):
        self.add_channel("feishu")
        self.enable_push()
        self.ok("set", "--json", stdin=json.dumps({"triggers": {"agent_submit": {"push": False}}}))
        out = self.ok("submit", "--json", "--agent", "codex", stdin="**重点** 无")
        self.assertEqual(out["push_skipped"], "这个触发设置了不推送")
        self.ok("set", "--json", stdin=json.dumps({"triggers": {"agent_submit": {"enabled": False}}}))
        code, _, err = self.cli("submit", "--json", "--agent", "codex", stdin="x")
        self.assertEqual(code, 2)

    def test_tick_daily_once_per_day(self):
        self.add_channel("feishu")
        self.enable_push()
        self.ok("set", "--json", stdin=json.dumps({"triggers": {"daily": {"enabled": True, "time": "00:00"}}}))
        first = self.ok("tick", "--json")
        self.assertEqual([d["trigger"] for d in first["done"]], ["daily"])
        self.assertEqual(self.ok("tick", "--json")["done"], [])
        self.assertEqual(len(self.posts), 1)

    def test_daily_due_respects_time_and_weekday(self):
        cfg = D.load_config()
        cfg["triggers"]["daily"].update(enabled=True, time="09:00", weekdays=[1])
        monday_8 = datetime(2026, 12, 7, 8, 59).astimezone()
        monday_9 = datetime(2026, 12, 7, 9, 0).astimezone()
        tuesday_9 = datetime(2026, 12, 8, 9, 30).astimezone()
        self.assertFalse(D.daily_due(cfg, {}, monday_8))
        self.assertTrue(D.daily_due(cfg, {}, monday_9))
        self.assertFalse(D.daily_due(cfg, {"last_daily": "2026-12-07"}, monday_9))
        self.assertFalse(D.daily_due(cfg, {}, tuesday_9))

    def test_tick_new_mail_alerts_only_new_focus_mail(self):
        self.add_channel("wecom")
        self.enable_push()
        self.ok("set", "--json", stdin=json.dumps({"triggers": {"new_mail": {"enabled": True}}}))
        self.assertEqual(self.ok("tick", "--json")["done"], [])  # 第一次只记下
        self.rows.insert(0, {"account": "a@163.com", "uid": "20", "sender": "x <x@y.com>", "subject": "合同请签",
                             "body": "", "date": iso(0)})
        self.rows.insert(0, {"account": "a@163.com", "uid": "21", "sender": "x <x@y.com>", "subject": "闲聊",
                             "body": "", "date": iso(0)})
        out = self.ok("tick", "--json")
        self.assertEqual([d["trigger"] for d in out["done"]], ["new_mail"])
        content = self.posts[-1][1]["markdown"]["content"]
        self.assertIn("合同请签", content)
        self.assertNotIn("闲聊", content)
        self.assertEqual(self.ok("tick", "--json")["done"], [])

    def test_schedule_writes_plist(self):
        out = self.ok("schedule", "--json", "--on")
        self.assertTrue(out["schedule"]["installed"])
        plist = Path(self.tmp.name, "digest", "dev.wicket.digest.plist").read_bytes()
        self.assertIn(b"tick", plist)
        self.assertFalse(self.ok("schedule", "--json", "--off")["schedule"]["installed"])


class GateDigestTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.patch_env = mock.patch.dict(os.environ, {"WICKET_GATE_DIR": self.tmp.name, "WICKET_GATE_NOTIFY": "0"})
        self.patch_env.start()
        self.g = load("wicket_gate_digest_under_test", "wicket-gate")
        self.calls = []

        def fake(args, stdin=None):
            self.calls.append((list(args), stdin))
            if args[:2] == ["digest", "material"]:
                acc = args[args.index("--account") + 1]
                return {"messages": [{"account": acc, "uid": "1", "sender": "Bank <bank@x.com>", "subject": "账单",
                                      "date": "2026-12-08"},
                                     {"account": acc, "uid": "2", "sender": "Friend <f@x.com>", "subject": "hi",
                                      "date": "2026-12-07"}], "errors": []}
            if args[:2] == ["digest", "submit"]:
                return {"ok": True, "pushed": [{"name": "群", "ok": True, "channel": "c_1"}], "push_skipped": ""}
            if args[:2] == ["digest", "skill"]:
                return {"source": "default", "markdown": "SKILL BODY"}
            raise AssertionError(args)

        self.g.run_wicket = fake
        self.tools = self.g.AgentTools("bot")

    def tearDown(self):
        self.patch_env.stop()
        self.tmp.cleanup()

    def test_material_needs_read_and_respects_sender_filter(self):
        with self.assertRaises(self.g.Denied):
            self.tools.digest_material()
        self.g.grant_direct("bot", ["a@163.com"], ["read"], 2, sender="bank")
        out = self.tools.digest_material(hours=12)
        self.assertEqual([m["uid"] for m in out["messages"]], ["1"])
        self.assertIn("--hours", self.calls[-1][0])

    def test_submit_needs_read_and_passes_markdown_on_stdin(self):
        with self.assertRaises(self.g.Denied):
            self.tools.submit_digest(markdown="x")
        self.g.grant_direct("bot", ["*"], ["read"], 2)
        out = self.tools.submit_digest(markdown="**重点** 无", title="日报")
        self.assertEqual(out["pushed"], [{"name": "群", "ok": True}])
        args, stdin = self.calls[-1]
        self.assertEqual(stdin, "**重点** 无")
        self.assertEqual(args[args.index("--agent") + 1], "bot")

    def test_mcp_exposes_prompt_and_tools(self):
        lines = [{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
                 {"jsonrpc": "2.0", "id": 2, "method": "prompts/list"},
                 {"jsonrpc": "2.0", "id": 3, "method": "prompts/get", "params": {"name": "daily_digest"}},
                 {"jsonrpc": "2.0", "id": 4, "method": "tools/list"},
                 {"jsonrpc": "2.0", "id": 5, "method": "prompts/get", "params": {"name": "nope"}}]
        stdout = io.StringIO()
        self.g.serve_mcp("bot", io.StringIO("".join(json.dumps(m) + "\n" for m in lines)), stdout)
        out = [json.loads(x) for x in stdout.getvalue().splitlines()]
        self.assertIn("prompts", out[0]["result"]["capabilities"])
        self.assertEqual(out[1]["result"]["prompts"][0]["name"], "daily_digest")
        self.assertEqual(out[2]["result"]["messages"][0]["content"]["text"], "SKILL BODY")
        self.assertTrue({"digest_material", "submit_digest"} <= {t["name"] for t in out[3]["result"]["tools"]})
        self.assertIn("error", out[4])


class SkillFileTests(unittest.TestCase):
    def test_default_skill_has_frontmatter_and_contract_names(self):
        text = (ROOT / "skills" / "mail-digest" / "SKILL.md").read_text(encoding="utf-8")
        self.assertTrue(text.startswith("---\nname: mail-digest\n"))
        for name in ("digest_material", "submit_digest", "request_access"):
            self.assertIn(name, text)


if __name__ == "__main__":
    unittest.main()
