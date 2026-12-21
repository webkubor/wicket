"""MCP 授权层看得到飞书 / Lark 账号：真实跑 wicket-gate → wicket 子进程，lark-cli 用假的，不联网。

运行：python3 -I -m unittest discover -s tests -v
"""
import json
import os
import stat
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from test_gate import load_gate
from test_lark import FAKE_LARK, READ_SCOPES

LARK_EMAIL = "zhang@corp.example"


class GateLarkTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        fake = root / "lark-cli"
        fake.write_text(FAKE_LARK)
        fake.chmod(fake.stat().st_mode | stat.S_IXUSR)
        (root / "lark.json").write_text(json.dumps({"profiles": {
            "global-corp": {"email": LARK_EMAIL, "brand": "lark"}}}))
        (root / "imap.json").write_text(json.dumps({"accounts": []}))
        env = {"HOME": str(root), "WICKET_LARK_BIN": str(fake), "WICKET_LARK_CONFIG": str(root / "lark.json"),
               "WICKET_IMAP_CONFIG": str(root / "imap.json"), "WICKET_AGENTLY_CONFIG": str(root / "agently.json"),
               "WICKET_AGENTLY_BIN": str(root / "missing-agently"), "WICKET_ALIAS_CONFIG": str(root / "aliases.json"),
               "WICKET_GATE_DIR": str(root / "gate"), "WICKET_GATE_NOTIFY": "0", "WICKET_SERVE": "0",
               "FAKE_LARK_SCOPES": READ_SCOPES, "FAKE_LARK_MODE": "ok",
               # 外面设成只看 imap 也不该影响 Agent 侧：授权层自己决定通道
               "WICKET_CHANNELS": "imap"}
        self.env = patch.dict(os.environ, env)
        self.env.start()
        self.g = load_gate()

    def tearDown(self):
        self.env.stop()
        self.tmp.cleanup()

    def test_agent_channels_include_lark(self):
        self.assertIn("lark", self.g.AGENT_CHANNELS.split(","))
        self.assertNotIn("mail", self.g.AGENT_CHANNELS.split(","))

    def test_wildcard_grant_lists_and_searches_lark_account(self):
        self.g.grant_direct("codex", ["*"], ["read"], 1)
        tools = self.g.AgentTools("codex")
        accounts = tools.list_accounts()
        self.assertIn(LARK_EMAIL, [a["email"] for a in accounts])
        self.assertEqual(next(a for a in accounts if a["email"] == LARK_EMAIL)["channel"], "lark")
        rows = tools.search(query="周报", scope="subject")
        self.assertTrue(rows)
        self.assertTrue(all(r.get("account") == LARK_EMAIL and r.get("channel") == "lark" for r in rows))
        msg = tools.read_message(account=LARK_EMAIL, uid="m1")
        self.assertEqual(msg["channel"], "lark")
        self.assertIn("482913", msg["body"])

    def test_lark_account_still_needs_its_own_grant(self):
        self.g.grant_direct("codex", ["someone@other.example"], ["read"], 1)
        tools = self.g.AgentTools("codex")
        self.assertNotIn(LARK_EMAIL, [a["email"] for a in tools.list_accounts()])
        with self.assertRaises(self.g.Denied):
            tools.read_message(account=LARK_EMAIL, uid="m1")

    def test_sender_filter_applies_to_lark_rows(self):
        self.g.grant_direct("codex", [LARK_EMAIL], ["read"], 1, sender="github.com")
        tools = self.g.AgentTools("codex")
        rows = tools.list_messages(account=LARK_EMAIL)
        self.assertEqual([r["uid"] for r in rows], ["m1"])


if __name__ == "__main__":
    unittest.main()
