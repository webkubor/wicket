"""wicket feedback：本机问题反馈收件箱。"""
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

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "wicket-feedback"


def load():
    loader = importlib.machinery.SourceFileLoader("wicket_feedback_under_test", str(SCRIPT))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


F = load()

REPORT = {
    "scene": {"page": "Agent 授权", "section": "Codex", "path": "Agent 授权 › Codex"},
    "error": "读不了 /Users/me/.codex/config.toml：TOMLDecodeError",
    "commands": [{"args": ["gate", "agents", "--json"], "ok": False, "ms": 120}],
    "env": {"app": "0.8.1"},
}


class FeedbackTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / "fb"
        env = patch.dict(os.environ, {"WICKET_FEEDBACK_DIR": str(self.root)})
        env.start()
        self.addCleanup(env.stop)
        self.addCleanup(self.tmp.cleanup)

    def cli(self, *args, stdin=""):
        out, err = io.StringIO(), io.StringIO()
        with patch("sys.stdin", io.StringIO(stdin)), redirect_stdout(out), redirect_stderr(err):
            code = F.main(list(args))
        return code, (json.loads(out.getvalue()) if out.getvalue().strip() else None), err.getvalue()

    def ok(self, *args, stdin=""):
        code, data, err = self.cli(*args, stdin=stdin)
        self.assertEqual(code, 0, err)
        return data

    def shot(self, name="wicket-feedback-test.png"):
        p = Path(tempfile.gettempdir()) / name
        p.write_bytes(b"\x89PNG fake")
        self.addCleanup(lambda: p.unlink(missing_ok=True))
        return p

    def test_add_stores_privately_with_screenshot(self):
        shot = self.shot()
        out = self.ok("add", "--json", "--screenshot", str(shot), stdin=json.dumps(REPORT))
        self.assertTrue(out["screenshot"])
        d = Path(out["dir"])
        self.assertFalse(shot.exists())  # 临时图搬走了
        self.assertEqual(stat.S_IMODE(self.root.stat().st_mode), 0o700)
        self.assertEqual(stat.S_IMODE(d.stat().st_mode), 0o700)
        self.assertEqual(stat.S_IMODE((d / "report.json").stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE((d / "screenshot.png").stat().st_mode), 0o600)
        item = self.ok("show", "--json", "--id", out["id"])
        self.assertEqual(item["report"]["scene"]["path"], "Agent 授权 › Codex")
        self.assertEqual(item["status"], "open")
        self.assertTrue(item["screenshot_path"].endswith("screenshot.png"))

    def test_screenshot_must_be_the_desktop_temp_capture(self):
        # 不让这个入口搬走任意文件：名字不对、不在系统临时目录的都不收，但反馈照样记下
        outside = Path(self.tmp.name) / "wicket-feedback-x.png"
        outside.write_bytes(b"png")
        wrong_name = self.shot("secret.png")
        for path in (outside, wrong_name, Path(self.tmp.name) / "nope.png"):
            out = self.ok("add", "--json", "--screenshot", str(path), stdin=json.dumps(REPORT))
            self.assertFalse(out["screenshot"])
            item = self.ok("show", "--json", "--id", out["id"])
            self.assertTrue(item["screenshot_error"])
        self.assertTrue(outside.exists())
        self.assertTrue(wrong_name.exists())

    def test_list_resolve_and_all(self):
        a = self.ok("add", "--json", stdin=json.dumps(REPORT))["id"]
        b = self.ok("add", "--json", stdin=json.dumps({**REPORT, "error": "别的错"}))["id"]
        listed = self.ok("list", "--json")
        self.assertEqual({i["id"] for i in listed["items"]}, {a, b})
        self.assertEqual(listed["items"][0]["scene"], "Agent 授权 › Codex")
        self.ok("resolve", "--json", "--id", a, "--note", "tomllib 不认的写法改成兼容解析")
        self.assertEqual([i["id"] for i in self.ok("list", "--json")["items"]], [b])
        self.assertEqual(len(self.ok("list", "--json", "--all")["items"]), 2)
        self.assertEqual(self.ok("show", "--json", "--id", a)["resolution"], "tomllib 不认的写法改成兼容解析")

    def test_rejects_bad_input(self):
        for stdin in ("not json", "{}", "[]", json.dumps({"scene": {}})):
            code, _, err = self.cli("add", "--json", stdin=stdin)
            self.assertEqual(code, 2, stdin)
            self.assertIn("错误", err)
        code, _, _ = self.cli("add", "--json", stdin=json.dumps({"error": "x" * (600 * 1024)}))
        self.assertEqual(code, 2)
        for bad_id in ("../etc", "fb_x", "fb_20261209-000000-zzzz"):
            code, _, _ = self.cli("show", "--json", "--id", bad_id)
            self.assertEqual(code, 2, bad_id)

    def test_prune_keeps_newest_and_drops_resolved_first(self):
        with patch.object(F, "MAX_ITEMS", 3):
            ids = []
            for i in range(3):
                ids.append(self.ok("add", "--json", stdin=json.dumps({"error": f"e{i}"}))["id"])
                # 同一秒内编号的时间部分一样，created_at 也可能一样；手动拉开先后
                d = self.root / ids[-1]
                item = json.loads((d / "report.json").read_text())
                item["created_at"] = f"2026-12-0{i + 1}T00:00:00+08:00"
                (d / "report.json").write_text(json.dumps(item))
            self.ok("resolve", "--json", "--id", ids[1])
            self.ok("add", "--json", stdin=json.dumps({"error": "new"}))
            left = {i["id"] for i in self.ok("list", "--json", "--all")["items"]}
        self.assertNotIn(ids[1], left)  # 已解决的先删
        self.assertIn(ids[0], left)
        self.assertEqual(len(left), 3)

    def test_main_cli_dispatches_feedback(self):
        from test_wicket import load_module
        mc = load_module()
        with patch.object(mc.os, "execv", side_effect=SystemExit(0)) as execv, self.assertRaises(SystemExit):
            mc.main(["feedback", "list", "--json"])
        self.assertTrue(str(execv.call_args.args[1][1]).endswith("wicket-feedback"))


if __name__ == "__main__":
    unittest.main()
