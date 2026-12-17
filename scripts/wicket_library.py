"""本机附件目录，仅保存邮件信封和附件名。"""
from __future__ import annotations

import os
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path


@contextmanager
def database():
    path = Path.home() / ".config" / "wicket" / "attachments.sqlite3"
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.close(os.open(path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600))
    db = sqlite3.connect(path)
    try:
        db.row_factory = sqlite3.Row
        with db:
            db.execute("""CREATE TABLE IF NOT EXISTS files(
                account TEXT, channel TEXT, folder TEXT, uid TEXT, id TEXT,
                filename TEXT, subject TEXT, sender TEXT, date TEXT, seen REAL,
                PRIMARY KEY(account,channel,folder,uid,id))""")
            db.execute("""CREATE TABLE IF NOT EXISTS cursors(
                account TEXT, channel TEXT, cursor TEXT, started REAL, scanned INTEGER,
                PRIMARY KEY(account,channel))""")
            yield db
    finally:
        db.close()


def store(db, message):
    for file in message.get("attachments") or []:
        db.execute("INSERT OR REPLACE INTO files VALUES(?,?,?,?,?,?,?,?,?,?)", (
            message["account"], message["channel"], message.get("folder") or "INBOX",
            str(message["uid"]), str(file["id"]), file["filename"], message.get("subject", ""),
            message.get("sender", ""), message.get("date", ""), time.time()))


def scan(w, acc, restart=False):
    owner = acc["key"], acc["channel"]
    with database() as db:
        old = db.execute("SELECT * FROM cursors WHERE account=? AND channel=?", owner).fetchone()
    if old and not restart and not old["cursor"] and time.time() - old["started"] < 900:
        return {"more": False, "scanned": old["scanned"], "changed": False}
    resume = old and old["cursor"] and not restart
    cursor = old["cursor"] if resume else ""
    started = old["started"] if resume else time.time()
    page = w.wicket_attachments.scan(w, acc, cursor)
    token = page.get("cursor") or ""
    if token and token == cursor:
        raise w.WicketError("附件查询未能继续，请重新扫描")
    count = (old["scanned"] if resume else 0) + page["scanned"]
    with database() as db:
        for message in page["messages"]:
            store(db, {**message, "account": owner[0], "channel": owner[1]})
        if not token:
            db.execute("DELETE FROM files WHERE account=? AND channel=? AND seen<?", (*owner, started))
        db.execute("INSERT OR REPLACE INTO cursors VALUES(?,?,?,?,?)", (*owner, token, started, count))
    return {"more": bool(token), "scanned": count, "changed": bool(page["messages"]) or not token}


def search(accounts, query, offset=0):
    if not accounts:
        return {"items": [], "total": 0}
    owners = [(a["key"], a["channel"]) for a in accounts]
    match = " OR ".join("(account=? AND channel=?)" for _ in owners)
    terms = [s.casefold() for s in query.split()][:12]
    where = f" WHERE ({match})" + " AND instr(fold(filename||' '||sender||' '||subject||' '||account||' '||aliases(account,channel)),?)>0" * len(terms)
    args = [v for pair in owners for v in pair] + terms
    with database() as db:
        aliases = {(a["key"], a["channel"]): " ".join(a.get("send_as_aliases", [])) for a in accounts}
        db.create_function("aliases", 2, lambda key, channel: aliases.get((key, channel), ""))
        db.create_function("fold", 1, lambda value: (value or "").casefold())
        total = db.execute("SELECT COUNT(*) FROM files" + where, args).fetchone()[0]
        rows = db.execute("SELECT account,channel,folder,uid,id,filename,subject,sender,date FROM files"
                          + where + " ORDER BY julianday(date) DESC,rowid DESC LIMIT 100 OFFSET ?", [*args, offset])
        return {"items": [dict(row) for row in rows], "total": total}
