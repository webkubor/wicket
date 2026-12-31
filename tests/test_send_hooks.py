import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import wicket_send_hooks as hooks  # noqa: E402


class SendHooksTest(unittest.TestCase):
    def _write_draft(self, gate_dir: Path, name: str, data: dict) -> Path:
        drafts = gate_dir / "drafts"
        drafts.mkdir(parents=True, exist_ok=True)
        path = drafts / f"{name}.json"
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        return path

    def test_reconciles_matching_pending_draft_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            gate_dir = Path(tmp)
            p_match = self._write_draft(gate_dir, "d_1", {
                "id": "d_1", "from": "Me@example.com", "to": "support@example.org",
                "subject": "申诉", "status": "pending", "decided": None,
            })
            p_other = self._write_draft(gate_dir, "d_2", {
                "id": "d_2", "from": "me@example.com", "to": "other@example.com",
                "subject": "申诉", "status": "pending", "decided": None,
            })
            p_rejected = self._write_draft(gate_dir, "d_3", {
                "id": "d_3", "from": "me@example.com", "to": "support@example.org",
                "subject": "申诉", "status": "rejected", "decided": "2026-12-29T10:00:00+08:00",
            })

            matched = hooks.reconcile_pending_drafts(gate_dir, "me@example.com", "Support@example.org", " 申诉 ")
            self.assertEqual([d["id"] for d in matched], ["d_1"])

            d1 = json.loads(p_match.read_text(encoding="utf-8"))
            self.assertEqual(d1["status"], "sent")
            self.assertEqual(d1["sent_by"], "cli")
            self.assertTrue(d1["decided"])
            self.assertEqual(json.loads(p_other.read_text(encoding="utf-8"))["status"], "pending")
            self.assertEqual(json.loads(p_rejected.read_text(encoding="utf-8"))["status"], "rejected")

    def test_cli_send_posts_notification_when_direct(self):
        calls = []
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {}, clear=False):
            os.environ.pop("WICKET_SERVE", None)
            os.environ.pop("WICKET_NOTIFY", None)
            os.environ.pop("WICKET_GATE_NOTIFY", None)
            res = hooks.after_cli_send(
                "me@example.com", "to@example.com", "测试主题", Path(tmp),
                desktop_running=lambda: True,
                post_notification=lambda t, m: calls.append((t, m)) or True,
            )
        self.assertEqual(res, {"reconciled": 0, "notified": True})
        self.assertEqual(len(calls), 1)
        self.assertIn("to@example.com", calls[0][1])

    def test_skips_osascript_when_desktop_handles_reconciled_draft(self):
        calls = []
        with tempfile.TemporaryDirectory() as tmp:
            gate_dir = Path(tmp)
            self._write_draft(gate_dir, "d_1", {
                "id": "d_1", "from": "me@example.com", "to": "to@example.com",
                "subject": "主题", "status": "pending",
            })
            with patch.dict(os.environ, {}, clear=False):
                os.environ.pop("WICKET_SERVE", None)
                os.environ.pop("WICKET_NOTIFY", None)
                os.environ.pop("WICKET_GATE_NOTIFY", None)
                res = hooks.after_cli_send(
                    "me@example.com", "to@example.com", "主题", gate_dir,
                    desktop_running=lambda: True,
                    post_notification=lambda t, m: calls.append((t, m)) or True,
                )
        self.assertEqual(res, {"reconciled": 1, "notified": False})
        self.assertEqual(calls, [])

    def test_skips_notification_in_desktop_serve_or_muted_env(self):
        calls = []
        with tempfile.TemporaryDirectory() as tmp:
            for env in ({"WICKET_SERVE": "1"}, {"WICKET_NOTIFY": "0"}, {"WICKET_GATE_NOTIFY": "0"}):
                with patch.dict(os.environ, env, clear=False):
                    res = hooks.after_cli_send(
                        "me@example.com", "to@example.com", "主题", Path(tmp),
                        desktop_running=lambda: False,
                        post_notification=lambda t, m: calls.append((t, m)) or True,
                    )
                    self.assertFalse(res["notified"])
        self.assertEqual(calls, [])


if __name__ == "__main__":
    unittest.main()
