from __future__ import annotations

import json
import os
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable


def _norm(value: str | None) -> str:
    return (value or "").strip().lower()


def _desktop_running() -> bool:
    try:
        return subprocess.run(
            ["pgrep", "-x", "wicket-desktop"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=3,
            check=False,
        ).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def _post_notification(title: str, message: str) -> bool:
    try:
        return subprocess.run(
            [
                "osascript",
                "-e",
                "on run argv",
                "-e",
                'display notification (item 2 of argv) with title (item 1 of argv) sound name "Glass"',
                "-e",
                "end run",
                title,
                message,
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=5,
            check=False,
        ).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def reconcile_pending_drafts(gate_dir: Path, sender: str, to: str, subject: str) -> list[dict]:
    drafts_dir = gate_dir / "drafts"
    if not drafts_dir.is_dir():
        return []
    key = (_norm(sender), _norm(to), (subject or "").strip())
    matched: list[dict] = []
    decided = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
    for path in sorted(drafts_dir.glob("*.json")):
        try:
            draft = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if not isinstance(draft, dict) or draft.get("status") != "pending":
            continue
        if (_norm(draft.get("from")), _norm(draft.get("to")), str(draft.get("subject") or "").strip()) != key:
            continue
        draft.update(status="sent", decided=decided, error=None, sent_by="cli")
        tmp = path.with_suffix(".tmp")
        try:
            tmp.write_text(json.dumps(draft, ensure_ascii=False, indent=2), encoding="utf-8")
            os.chmod(tmp, 0o600)
            os.replace(tmp, path)
            matched.append(draft)
        except OSError:
            tmp.unlink(missing_ok=True)
    return matched


def after_cli_send(
    sender: str,
    to: str,
    subject: str,
    gate_dir: Path,
    *,
    desktop_running: Callable[[], bool] = _desktop_running,
    post_notification: Callable[[str, str], bool] = _post_notification,
) -> dict[str, object]:
    reconciled = reconcile_pending_drafts(gate_dir, sender, to, subject)
    if (
        os.environ.get("WICKET_SERVE") == "1"
        or os.environ.get("WICKET_NOTIFY") == "0"
        or os.environ.get("WICKET_GATE_NOTIFY") == "0"
    ):
        return {"reconciled": len(reconciled), "notified": False}
    # 桌面端运行且已把同名草稿转为 sent 时，交由桌面端轮询发带 Wicket 图标的通知，避免重复弹两条
    if reconciled and desktop_running():
        return {"reconciled": len(reconciled), "notified": False}
    summary = f"{to}：{(subject or '(无主题)')[:50]}"
    return {"reconciled": len(reconciled), "notified": post_notification("Wicket · 邮件已发出", summary)}
