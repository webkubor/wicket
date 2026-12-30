import importlib.machinery
import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

try:
    import tomllib
except ImportError:  # 系统自带的 Python 3.9
    tomllib = None

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "wicket-gate"


def load_gate():
    loader = importlib.machinery.SourceFileLoader("wicket_gate_agents_test", str(SCRIPT))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


G = load_gate()


class AgentLinkTests(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        self.gate = tempfile.TemporaryDirectory()
        self.h = Path(self.home.name)
        self.env = mock.patch.dict(os.environ, {"WICKET_AGENT_HOME": self.home.name,
                                                "WICKET_GATE_DIR": self.gate.name, "WICKET_GATE_NOTIFY": "0"})
        self.env.start()
        (self.h / ".local/bin").mkdir(parents=True)
        (self.h / ".local/bin/wicket").write_text("#!/bin/sh\n")

    def tearDown(self):
        self.env.stop()
        self.home.cleanup()
        self.gate.cleanup()

    def write(self, rel, text):
        p = self.h / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)
        return p

    def agent(self, agent_id):
        return next(a for a in G.list_agents()["agents"] if a["id"] == agent_id)

    def test_nothing_installed(self):
        self.assertEqual(self.agent("cursor")["status"], "not_installed")

    def test_json_roundtrip_keeps_other_servers(self):
        p = self.write(".cursor/mcp.json", json.dumps({"mcpServers": {"magpie": {"url": "x"}}, "keep": 1}))
        self.assertEqual(self.agent("cursor")["status"], "not_connected")
        info = G.connect_agent("cursor")
        self.assertEqual((info["status"], info["agent_names"]), ("connected", ["cursor"]))
        data = json.loads(p.read_text())
        self.assertEqual(data["mcpServers"]["mail"]["args"], ["mcp", "--agent", "cursor"])
        self.assertTrue(data["mcpServers"]["mail"]["command"].endswith(".local/bin/wicket"))
        self.assertEqual(data["mcpServers"]["magpie"], {"url": "x"})
        self.assertTrue(list(p.parent.glob("mcp.json.bak-wicket-*")))
        G.connect_agent("cursor")  # 再接一次不重复写
        self.assertEqual(len(json.loads(p.read_text())["mcpServers"]), 2)
        info = G.disconnect_agent("cursor")
        self.assertEqual(info["status"], "not_connected")
        self.assertEqual(json.loads(p.read_text()), {"mcpServers": {"magpie": {"url": "x"}}, "keep": 1})

    def test_zcode_config_under_mcp_servers(self):
        p = self.write(".zcode/cli/config.json", json.dumps({
            "mcp": {"servers": {"magpie": {"url": "http://x"}}}, "plugins": {"a": 1},
        }))
        self.assertEqual(self.agent("zcode")["status"], "not_connected")
        info = G.connect_agent("zcode")
        self.assertEqual((info["status"], info["agent_names"]), ("connected", ["zcode"]))
        data = json.loads(p.read_text())
        self.assertEqual(data["mcp"]["servers"]["mail"], {
            "command": str(self.h / ".local/bin/wicket"), "args": ["mcp", "--agent", "zcode"],
        })
        self.assertEqual(data["mcp"]["servers"]["magpie"], {"url": "http://x"})
        self.assertEqual(data["plugins"], {"a": 1})
        G.connect_agent("zcode")  # 再接一次不重复写
        self.assertEqual(len(json.loads(p.read_text())["mcp"]["servers"]), 2)
        # 另一处 agent 名字也认得出来
        G.disconnect_agent("zcode")
        p.write_text(json.dumps({"mcp": {"servers": {"mail": {
            "command": "/usr/local/bin/wicket", "args": ["mcp", "--agent", "zcode-work"]}}}}))
        self.assertEqual(self.agent("zcode")["agent_names"], ["zcode-work"])
        G.disconnect_agent("zcode")
        self.assertEqual(json.loads(p.read_text()), {"mcp": {"servers": {}}})

    def test_claude_code_project_entry_detected(self):
        self.write(".claude.json", json.dumps({"projects": {"/x": {"mcpServers": {"m": {
            "command": "/usr/local/bin/wicket", "args": ["mcp", "--agent", "cc-work"]}}}}}))
        a = self.agent("claude-code")
        self.assertEqual((a["connected"], a["agent_names"]), (True, ["cc-work"]))

    def test_grant_and_pending_status(self):
        self.write(".cursor/mcp.json", "{}")
        G.connect_agent("cursor")
        G.grant_direct("cursor", ["a@163.com"], ["read"], 1)
        self.assertEqual(self.agent("cursor")["status"], "authorized")
        self.assertEqual(len(self.agent("cursor")["grants"]), 1)
        G.create_request("cursor", ["a@163.com"], ["draft"], "写回信")
        self.assertEqual(self.agent("cursor")["status"], "pending")

    def test_unknown_agent_listed_in_others(self):
        G.grant_direct("my-bot", ["a@163.com"], ["read"], 1)
        others = G.list_agents()["others"]
        self.assertEqual([o["id"] for o in others], ["my-bot"])
        self.assertEqual(others[0]["status"], "authorized")

    @unittest.skipUnless(tomllib, "要用 tomllib 核对写出来的文件")
    def test_codex_toml(self):
        p = self.write(".codex/config.toml", 'model = "x"\n\n[mcp_servers.magpie]\nurl = "u"\n')
        G.connect_agent("codex")
        data = tomllib.loads(p.read_text())
        self.assertEqual(data["mcp_servers"]["mail"]["args"], ["mcp", "--agent", "codex"])
        self.assertEqual(self.agent("codex")["status"], "connected")
        G.disconnect_agent("codex")
        self.assertEqual(tomllib.loads(p.read_text()), {"model": "x", "mcp_servers": {"magpie": {"url": "u"}}})

    @unittest.skipUnless(tomllib, "要用 tomllib 核对写出来的文件")
    def test_dsh_toml(self):
        p = self.write(".deepseek/config.toml", 'default_text_model = "deepseek-v4-pro"\n')
        G.connect_agent("dsh")
        data = tomllib.loads(p.read_text())
        self.assertEqual(data["mcp_servers"]["mail"]["args"], ["mcp", "--agent", "dsh"])
        self.assertEqual(self.agent("dsh")["status"], "connected")
        G.disconnect_agent("dsh")
        self.assertEqual(tomllib.loads(p.read_text()), {"default_text_model": "deepseek-v4-pro"})

    def test_toml_agents_detected_without_tomllib(self):
        """App 自带的命令行跑在系统 Python 3.9 上，没有 tomllib 也要认得出 Codex 接没接。"""
        with mock.patch.dict("sys.modules", {"tomllib": None}):
            self.write(".codex/config.toml", 'model = "x"\n\n[mcp_servers.magpie]\nurl = "u"\n')
            self.assertEqual(self.agent("codex")["status"], "not_connected")
            G.connect_agent("codex")
            a = self.agent("codex")
            self.assertEqual((a["status"], a["agent_names"]), ("connected", ["codex"]))
            G.disconnect_agent("codex")
            self.assertEqual(self.agent("codex")["status"], "not_connected")

    def test_simple_toml_reader_matches_tomllib(self):
        text = """model = "x" # [mcp_servers.no]
[mcp_servers.mail] # 邮箱
command = "/a b/wicket"
args = [
  "mcp", # 注释 "x"
  '--agent', "co#d\\"ex",
]
[mcp_servers.mail.env]
command = "别认错"
[[other]]
args = ["no"]
[mcp_servers."quoted name"]
command = 'wicket'
args = []
"""
        want = {"mail": {"command": "/a b/wicket", "args": ["mcp", "--agent", 'co#d"ex']},
                "quoted name": {"command": "wicket", "args": []}}
        self.assertEqual(G._toml_mcp_servers(text)["mcp_servers"], want)
        if tomllib:
            full = tomllib.loads(text)["mcp_servers"]
            self.assertEqual({n: {k: s[k] for k in ("command", "args")} for n, s in full.items()}, want)

    def test_custom_agent_dropin(self):
        self.write(
            ".config/wicket/agents.d/mybot.json",
            json.dumps({
                "id": "mybot",
                "label": "MyBot",
                "fmt": "json-mcpServers",
                "config": "~/.mybot/mcp.json",
                "icon": "https://mybot.example.com/icon.png",
            }),
        )
        p = self.write(".mybot/mcp.json", json.dumps({"mcpServers": {}}))
        G.connect_agent("mybot")
        data = json.loads(p.read_text())
        self.assertEqual(data["mcpServers"]["mail"]["args"], ["mcp", "--agent", "mybot"])
        self.assertEqual(self.agent("mybot")["status"], "connected")
        G.disconnect_agent("mybot")
        self.assertEqual(json.loads(p.read_text()), {"mcpServers": {}})

    def test_hermes_yaml(self):
        orig = "mcp_servers:\n  magpie:\n    url: http://x\nmodel: y\n"
        p = self.write(".hermes/config.yaml", orig)
        G.connect_agent("hermes")
        text = p.read_text()
        self.assertIn("  mail:\n    command:", text)
        self.assertIn('"--agent", "hermes"', text)
        self.assertEqual(self.agent("hermes")["agent_names"], ["hermes"])
        G.disconnect_agent("hermes")
        self.assertEqual(p.read_text(), orig)

    def test_alma_mcp_json(self):
        p = self.write(".config/alma/mcp.json", json.dumps({"mcpServers": {"computer-use": {"command": "alma"}}}))
        self.assertEqual(self.agent("alma")["status"], "not_connected")
        info = G.connect_agent("alma")
        self.assertEqual((info["status"], info["agent_names"]), ("connected", ["alma"]))
        data = json.loads(p.read_text())
        self.assertEqual(data["mcpServers"]["mail"]["args"], ["mcp", "--agent", "alma"])
        self.assertEqual(data["mcpServers"]["computer-use"], {"command": "alma"})
        self.assertTrue((self.h / ".config/alma/skills/wicket/SKILL.md").is_file())
        info = G.disconnect_agent("alma")
        self.assertEqual(info["status"], "not_connected")
        self.assertEqual(json.loads(p.read_text()), {"mcpServers": {"computer-use": {"command": "alma"}}})

    def test_openclaw_config_under_mcp_servers(self):
        p = self.write(".openclaw/openclaw.json", json.dumps({"theme": "dark"}))
        self.assertEqual(self.agent("openclaw")["status"], "not_connected")
        info = G.connect_agent("openclaw")
        self.assertEqual((info["status"], info["agent_names"]), ("connected", ["openclaw"]))
        data = json.loads(p.read_text())
        self.assertEqual(data["mcp"]["servers"]["mail"], {
            "command": str(self.h / ".local/bin/wicket"), "args": ["mcp", "--agent", "openclaw"],
        })
        self.assertEqual(data["theme"], "dark")
        self.assertTrue((self.h / ".openclaw/skills/wicket/SKILL.md").is_file())
        info = G.disconnect_agent("openclaw")
        self.assertEqual(info["status"], "not_connected")
        self.assertEqual(json.loads(p.read_text()), {"theme": "dark", "mcp": {"servers": {}}})

    def test_goose_yaml_without_section(self):
        p = self.write(".config/goose/config.yaml", "GOOSE_MODEL: x\n")
        G.connect_agent("goose")
        self.assertIn("extensions:\n  mail:\n    enabled: true", p.read_text())
        self.assertTrue(self.agent("goose")["connected"])

    def test_opencode(self):
        p = self.write(".config/opencode/opencode.json", json.dumps({"mcp": {"magpie": {"type": "remote"}}}))
        G.connect_agent("opencode")
        cmd = json.loads(p.read_text())["mcp"]["mail"]["command"]
        self.assertEqual(cmd[1:], ["mcp", "--agent", "opencode"])
        self.assertEqual(self.agent("opencode")["status"], "connected")

    def test_unknown_id_rejected(self):
        with self.assertRaises(G.GateError):
            G.connect_agent("nope")

    def test_bad_json_reported_not_crash(self):
        self.write(".cursor/mcp.json", "{oops")
        a = self.agent("cursor")
        self.assertIn("读不了", a["error"])
        self.assertIn("第 1 行格式不对", a["error"])
        with self.assertRaises(G.GateError):
            G.connect_agent("cursor")

    @unittest.skipUnless(tomllib, "指出重复行要靠 tomllib")
    def test_codex_duplicate_key_names_the_line(self):
        self.write(".codex/config.toml", '[projects."/a"]\ntrust_level = "trusted"\n\ntrust_level = "trusted"\n')
        a = self.agent("codex")
        self.assertIn("第 4 行有重复的设置项", a["error"])
        self.assertNotIn("TOMLDecodeError", a["error"])

    def test_connect_installs_and_disconnect_removes_managed_skill(self):
        self.write(".cursor/mcp.json", json.dumps({"mcpServers": {}}))
        G.connect_agent("cursor")
        skill_file = self.h / ".cursor/skills/wicket/SKILL.md"
        self.assertTrue(skill_file.is_file())
        self.assertIn("name: wicket", skill_file.read_text(encoding="utf-8"))
        self.assertTrue((self.h / ".cursor/skills/wicket/.wicket-gate-managed").is_file())
        G.disconnect_agent("cursor")
        self.assertFalse(skill_file.exists())
        self.assertFalse((self.h / ".cursor/skills/wicket").exists())

    def test_connect_and_disconnect_preserve_existing_skill_symlink(self):
        self.write(".claude.json", json.dumps({"mcpServers": {}}))
        src = self.h / "dev-wicket"
        src.mkdir()
        (src / "SKILL.md").write_text("dev-source\n", encoding="utf-8")
        link = self.h / ".claude/skills/wicket"
        link.parent.mkdir(parents=True, exist_ok=True)
        link.symlink_to(src)
        G.connect_agent("claude-code")
        self.assertTrue(link.is_symlink())
        self.assertEqual((src / "SKILL.md").read_text(encoding="utf-8"), "dev-source\n")
        G.disconnect_agent("claude-code")
        self.assertTrue(link.is_symlink())


if __name__ == "__main__":
    unittest.main()
