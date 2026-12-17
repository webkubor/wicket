"""本机下载记录。只处理 Wicket 登记过、且仍与下载时一致的文件。"""
from __future__ import annotations

import hashlib
import os
import sqlite3
import stat
import subprocess
import sys
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4


@contextmanager
def _database():
    path = Path.home() / ".config" / "wicket" / "downloads.sqlite3"
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd = os.open(path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode) or os.fstat(fd).st_nlink != 1:
            raise ValueError("下载记录路径无效")
        os.fchmod(fd, 0o600)
    finally:
        os.close(fd)
    db = sqlite3.connect(path)
    try:
        db.row_factory = sqlite3.Row
        with db:
            db.execute("""CREATE TABLE IF NOT EXISTS downloads (
                id TEXT PRIMARY KEY, filename TEXT NOT NULL UNIQUE, account TEXT NOT NULL,
                uid TEXT NOT NULL, folder TEXT NOT NULL, attachment_id TEXT NOT NULL,
                original_name TEXT NOT NULL, size INTEGER NOT NULL, downloaded_at TEXT NOT NULL,
                device TEXT NOT NULL, inode TEXT NOT NULL, mtime_ns INTEGER NOT NULL, digest TEXT NOT NULL
            )""")
            yield db
    finally:
        db.close()


def _path(filename: str) -> Path:
    folder = Path.home() / "Downloads"
    if (not filename or filename in (".", "..") or "/" in filename or "\\" in filename
            or "\x00" in filename or folder.is_symlink()):
        raise ValueError("下载文件路径无效")
    return folder / filename


def _fingerprint(path: Path) -> tuple:
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as handle:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise ValueError("下载文件必须是普通文件")
        digest = hashlib.sha256()
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
        after = path.lstat()
        if not os.path.samestat(info, after) or info.st_ctime_ns != after.st_ctime_ns:
            raise ValueError("下载文件已更改")
        return str(info.st_dev), str(info.st_ino), info.st_mtime_ns, digest.hexdigest(), info.st_size


def register(filename: str, account: str, uid: str, folder: str, attachment_id: str, original_name: str) -> dict:
    device, inode, mtime_ns, digest, size = _fingerprint(_path(filename))
    record = dict(id=uuid4().hex, filename=filename, account=account, uid=uid, folder=folder,
                  attachment_id=attachment_id, original_name=original_name, size=size,
                  downloaded_at=datetime.now(timezone.utc).isoformat())
    with _database() as db:
        db.execute("""INSERT OR REPLACE INTO downloads VALUES
                      (:id,:filename,:account,:uid,:folder,:attachment_id,:original_name,:size,
                       :downloaded_at,:device,:inode,:mtime_ns,:digest)""",
                   dict(record, device=device, inode=inode, mtime_ns=mtime_ns, digest=digest))
    return record


def list_downloads() -> list[dict]:
    with _database() as db:
        rows = db.execute("""SELECT id,filename,account,uid,folder,attachment_id,original_name,size,downloaded_at
                             FROM downloads ORDER BY downloaded_at DESC, rowid DESC""")
        return [dict(row) for row in rows]


def _trash(path: Path) -> None:
    if sys.platform != "darwin":
        raise OSError("当前系统不支持移至废纸篓")
    subprocess.run(["/usr/bin/trash", str(path)], check=True, timeout=15,
                   stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if os.path.lexists(path):
        raise OSError("文件未移至废纸篓")


def clear(ids: list[str]) -> dict:
    selected = set(ids)
    removed = 0
    with _database() as db:
        for key in selected:
            row = db.execute("SELECT * FROM downloads WHERE id=?", (key,)).fetchone()
            if not row:
                continue
            try:
                path = _path(row["filename"])
                if _fingerprint(path) != tuple(row[k] for k in ("device", "inode", "mtime_ns", "digest", "size")):
                    continue
                _trash(path)
            except (OSError, ValueError, subprocess.SubprocessError):
                continue
            db.execute("DELETE FROM downloads WHERE id=?", (key,))
            removed += 1
    return {"removed": removed, "skipped": len(selected) - removed}
