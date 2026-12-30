"""「已发送」：各账号发出去的信（默认只挑回复类邮件，include_all 时全部列出），标出对方回没回、是不是 Agent 代发。

这里只放纯逻辑（不联网、不读真实配置以外的东西），取信在 wicket 的 cmd_replies 里做，方便单测。

行结构（wicket replies --json 的每个元素）：
  account / channel / uid / folder / index   定位这封信，桌面端拿去 `wicket read`
  date / subject / to / sender               发送时间、主题、收件人、发件人（自己）
  replied   True / False；草稿还没发出时是 None
  reply     对方最早的一封回信 {date, sender, subject, uid, folder}，没有就是 None
  agent     Agent 代发记录 {name, draft_id, status}，status 是 sent / pending / failed；不是代发就是 None
  is_reply  是不是回复类邮件；新写的信是 False
  source    mailbox（来自邮箱已发送）/ gate（只在 Agent 授权层的草稿记录里）
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone
from email.utils import getaddresses, parsedate_to_datetime
from pathlib import Path

# 回复类主题：Re: / RE： / 回复: / 答复: / 回覆:，允许 Re[2]: 这种计数写法
_REPLY_PREFIX = re.compile(r"^\s*(?:re|回复|答复|回覆)\s*(?:\[\d+\])?\s*[:：]", re.IGNORECASE)
# 比较主题时去掉的前缀（回复和转发都算），可能叠好几层
_ANY_PREFIX = re.compile(r"^\s*(?:re|fw|fwd|aw|sv|回复|答复|回覆|转发|轉發)\s*(?:\[\d+\])?\s*[:：]\s*", re.IGNORECASE)
_MSGID = re.compile(r"<[^<>\s]+>")
# Agent 草稿和邮箱里那封信对得上的时间窗：草稿批准到邮件服务器落库，前后放宽一天半
DRAFT_MATCH_WINDOW = timedelta(hours=36)
PENDING_STATUSES = ("pending", "failed", "sending")


def is_reply(subject: str = "", in_reply_to: str = "", references: str = "") -> bool:
    """这封发出去的信是不是回复：带 In-Reply-To / References 头，或主题以 Re: / 回复: / 答复: 开头。"""
    if (in_reply_to or "").strip() or (references or "").strip():
        return True
    return bool(_REPLY_PREFIX.match(subject or ""))


def normalize_subject(subject: str) -> str:
    """去掉层层 Re: / Fwd: / 回复: 前缀，压掉多余空白，转小写，用来认「同一个话题」。"""
    s = subject or ""
    while True:
        stripped = _ANY_PREFIX.sub("", s, count=1)
        if stripped == s:
            break
        s = stripped
    return " ".join(s.split()).lower()


def addresses(*values) -> set[str]:
    """把 To / Cc / From 这类头拆成小写地址集合。"""
    out = set()
    for _name, addr in getaddresses([v for v in values if v]):
        addr = addr.strip().lower()
        if "@" in addr:
            out.add(addr)
    return out


def message_ids(*values) -> set[str]:
    """In-Reply-To / References 里的 Message-ID，统一小写、带尖括号。"""
    out = set()
    for v in values:
        if isinstance(v, (list, tuple)):
            v = " ".join(str(x) for x in v)
        for mid in _MSGID.findall(str(v or "")):
            out.add(mid.lower())
        # 有的接口给的是不带尖括号的裸 id
        text = str(v or "").strip()
        if text and not _MSGID.search(text) and " " not in text and "@" in text:
            out.add(f"<{text.lower()}>")
    return out


def parse_date(value) -> datetime | None:
    """ISO 8601、RFC 2822 或毫秒时间戳都认；没有时区的按本机时区。认不出返回 None。"""
    if value in (None, ""):
        return None
    dt = None
    if isinstance(value, (int, float)) or (isinstance(value, str) and value.isdigit()):
        try:
            return datetime.fromtimestamp(int(value) / 1000, tz=timezone.utc)
        except (OverflowError, OSError, ValueError):
            return None
    text = str(value).strip()
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        try:
            dt = parsedate_to_datetime(text)
        except (TypeError, ValueError, IndexError):
            return None
    if dt.tzinfo is None:
        dt = dt.astimezone()
    return dt


def find_reply(sent: dict, inbox: list[dict], self_addresses=()) -> dict | None:
    """同一线程里，这封信发出之后对方最早的一封来信；没有返回 None。

    认「同一线程」两条路，命中一条就算：
      1. 来信的 In-Reply-To / References 里有这封信的 Message-ID（最准，IMAP 能拿到）；
      2. 去掉 Re:/回复: 后主题相同，且来信的发件人是这封信的收件人之一（拿不到信头的通道靠它）。
    自己发的（发件人是本账号或别名）不算对方回复。
    """
    sent_at = parse_date(sent.get("date"))
    if sent_at is None:
        return None
    mine = {a.lower() for a in self_addresses if a}
    mid = (sent.get("message_id") or "").strip().lower()
    if mid and not mid.startswith("<"):
        mid = f"<{mid}>"
    topic = normalize_subject(sent.get("subject", ""))
    recipients = addresses(sent.get("to", ""), sent.get("cc", "")) - mine
    best, best_at = None, None
    for row in inbox:
        at = parse_date(row.get("date"))
        if at is None or at <= sent_at:
            continue
        who = addresses(row.get("sender", ""))
        if not who or who & mine:
            continue
        linked = bool(mid) and mid in message_ids(row.get("in_reply_to"), row.get("references"))
        same_topic = bool(topic) and normalize_subject(row.get("subject", "")) == topic and bool(who & recipients)
        if not (linked or same_topic):
            continue
        if best_at is None or at < best_at:
            best, best_at = row, at
    return best


def load_gate_drafts(directory: Path) -> list[dict]:
    """只读 Agent 授权层的草稿记录（gate/drafts/d_*.json）。目录不存在或文件坏了就跳过。"""
    folder = Path(directory) / "drafts"
    if not folder.is_dir():
        return []
    drafts = []
    for path in sorted(folder.glob("d_*.json")):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(data, dict) and data.get("id"):
            drafts.append(data)
    return drafts


def _draft_time(draft: dict) -> datetime | None:
    return parse_date(draft.get("decided") or draft.get("created"))


def _draft_matches(draft: dict, row: dict) -> bool:
    if (draft.get("from") or "").strip().lower() != (row.get("account") or "").lower():
        return False
    if normalize_subject(draft.get("subject", "")) != normalize_subject(row.get("subject", "")):
        return False
    want, got = addresses(draft.get("to", "")), addresses(row.get("to", ""))
    if want and got and not want & got:
        return False
    a, b = _draft_time(draft), parse_date(row.get("date"))
    return a is not None and b is not None and abs(a - b) <= DRAFT_MATCH_WINDOW


def _agent(draft: dict, status: str) -> dict:
    return {"name": str(draft.get("agent") or ""), "draft_id": str(draft.get("id") or ""), "status": status}


def assemble(results: list[dict], drafts: list[dict], limit: int = 50, include_all: bool = False) -> list[dict]:
    """把各账号取回来的信拼成已发送列表，新的在前。默认只留回复类邮件，include_all 时新写的信也留。

    results 每项是一个账号：
      {"account", "channel", "self": [自己的地址], "sent": [已发送的行], "inbox": [收件箱的行]}
    或者取信失败的 {"account", "error", ...}，原样放到结果最后（和其他多账号命令一样）。
    已发送的行至少有 account/uid/folder/date/subject/to，IMAP 还会带 message_id/in_reply_to/references。
    """
    rows, errors = [], []
    inboxes: dict[str, tuple[list[dict], set]] = {}
    for res in results:
        if "error" in res:
            errors.append(res)
            continue
        mine = set(res.get("self") or []) | {res.get("account") or ""}
        inbox = res.get("inbox") or []
        inboxes[(res.get("account") or "").lower()] = (inbox, mine)
        for sent in res.get("sent") or []:
            reply_mail = is_reply(sent.get("subject", ""), sent.get("in_reply_to", ""), sent.get("references", ""))
            if not (include_all or reply_mail):
                continue
            hit = find_reply(sent, inbox, mine)
            rows.append({
                "account": sent.get("account") or res.get("account"), "channel": sent.get("channel") or res.get("channel"),
                "uid": sent.get("uid"), "folder": sent.get("folder") or "sent", "index": sent.get("index", 0),
                "date": sent.get("date", ""), "subject": sent.get("subject", ""), "to": sent.get("to", ""),
                "sender": sent.get("sender", ""), "read": True,
                "replied": hit is not None,
                "reply": None if hit is None else {k: hit.get(k) for k in ("date", "sender", "subject", "uid", "folder")},
                "agent": None, "is_reply": reply_mail, "source": "mailbox",
            })
    used = set()
    for row in rows:
        for d in drafts:
            if d.get("id") in used or d.get("status") != "sent":
                continue
            if _draft_matches(d, row):
                row["agent"] = _agent(d, "sent")
                used.add(d.get("id"))
                break
    for d in drafts:
        status = d.get("status")
        reply_mail = is_reply(d.get("subject", ""))
        if d.get("id") in used or not (include_all or reply_mail):
            continue
        if status not in ("sent", *PENDING_STATUSES):
            continue
        account = (d.get("from") or "").strip().lower()
        if account not in inboxes:
            continue  # 只看这次查到的账号；--account 过滤或这个账号取信失败时，不把它的草稿带进来
        pending = status in PENDING_STATUSES
        date = (d.get("created") if pending else d.get("decided") or d.get("created")) or ""
        inbox, mine = inboxes[account]
        hit = None if pending else find_reply({"date": date, "subject": d.get("subject", ""), "to": d.get("to", ""),
                                               "cc": d.get("cc", "")}, inbox, mine)
        rows.append({
            "account": account, "channel": "gate", "uid": None, "folder": "", "index": 0,
            "date": date, "subject": d.get("subject", ""), "to": d.get("to", ""), "sender": account, "read": True,
            "replied": None if pending else hit is not None,
            "reply": None if hit is None else {k: hit.get(k) for k in ("date", "sender", "subject", "uid", "folder")},
            "agent": _agent(d, "failed" if status == "failed" else ("pending" if pending else "sent")),
            "is_reply": reply_mail, "source": "gate",
        })
    epoch = datetime.min.replace(tzinfo=timezone.utc)
    rows.sort(key=lambda r: parse_date(r.get("date")) or epoch, reverse=True)
    return rows[:max(1, limit)] + errors
