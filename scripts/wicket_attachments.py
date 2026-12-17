"""Attachment inventory. A cursor belongs to one mailbox; no message bodies are stored."""
from __future__ import annotations

from email import message_from_bytes, policy
from email.message import EmailMessage
from email.utils import quote
from io import BytesIO
import json
import os
from pathlib import Path
import re
import shutil
import tempfile
import subprocess
import sys


def _result(messages, cursor, scanned):
    return {"messages": [m for m in messages if m["attachments"]], "cursor": cursor, "scanned": scanned}


def _lark_metadata(w, acc, ids):
    if not ids:
        return {}
    data = w.run_lark(["mail", "user_mailbox.messages", "batch_get", "--user-mailbox-id", "me",
                       "--data", json.dumps({"message_ids": ids, "format": "metadata"})], acc["lark_profile"])
    return {m["message_id"]: m for m in data.get("messages", [])}


def lark_files(data):
    return [{"id": str(a["id"]), "filename": str(a.get("filename") or "attachment")}
            for a in data.get("attachments") or []
            if isinstance(a, dict) and a.get("id") and not a.get("is_inline")]


def _lark_page(w, acc, cursor):
    args = ["mail", "+triage", "--format", "json", "--max", "20", "--filter", '{"has_attachment":true}']
    if cursor:
        args += ["--page-token", cursor]
    data = w.run_lark(args, acc["lark_profile"])
    rows = data["messages"] or []
    metadata = _lark_metadata(w, acc, [row["message_id"] for row in rows])
    messages = []
    for row in rows:
        uid = row["message_id"]
        if uid not in metadata:
            raise w.WicketError("部分飞书邮件的附件信息未返回，请重试")
        mail = metadata[uid]
        messages.append({"account": acc["key"], "channel": "lark", "uid": uid, "folder": "INBOX",
                         "subject": row.get("subject") or "", "sender": w._lark_sender(row.get("from")),
                         "date": w._iso_date(row.get("date") or ""), "read": "UNREAD" not in (mail.get("label_ids") or []),
                         "attachments": lark_files(mail)})
    return _result(messages, (data.get("page_token") or None) if data.get("has_more") else "", len(rows))


def agently_attachments(data):
    return [{"id": a.get("attachment_id") or f"large:{i}", "filename": a.get("filename") or "attachment"}
            for i, a in enumerate(data.get("attachments") or [])
            if isinstance(a, dict) and not a.get("is_inline") and (a.get("attachment_id") or a.get("download_url"))]


def _agently_page(w, acc, cursor):
    args = ["message", "+search", "--has-attachments", "--limit", "8"]
    if cursor:
        args += ["--cursor", cursor]
    data = w.run_agently(args)
    rows = data["data"] or []
    page = data.get("pagination") or {}
    messages = []
    for row in rows:
        uid = row["message_id"]
        mail = w.run_agently(["message", "+read", "--id", uid], timeout=10)
        messages.append({"account": acc["key"], "channel": "agently", "uid": uid, "folder": "INBOX",
                         "subject": row.get("subject") or "", "sender": w._agently_sender(row),
                         "date": w._iso_date(row.get("created_at") or ""), "read": row.get("is_read"),
                         "attachments": agently_attachments(mail)})
    return _result(messages, (page.get("next_cursor") or None) if page.get("has_more") else "", len(rows))


def _file(part, section):
    name = part.get_filename()
    disposition = part.get_content_disposition()
    if disposition == "inline" or (disposition != "attachment" and not name):
        return None
    return {"id": section or "1", "filename": name or "attachment"}


def imap_attachments(msg, section=""):
    file = _file(msg, section)
    if file:
        return [file]
    if msg.get_content_maintype() != "multipart" or not msg.is_multipart():
        return []
    return [item for i, child in enumerate(msg.get_payload(), 1)
            for item in imap_attachments(child, f"{section}.{i}" if section else str(i))]


# IMAP BODYSTRUCTURE is a nested list of quoted strings, literals, numbers and NIL.
_TOKENS = re.compile(rb'\(|\)|"(?:[^"\\]|\\.)*"|[^\s()"]+')


def _structures(data):
    pending = b""
    for item in data or []:
        if isinstance(item, tuple):
            prefix, literal = item
            escaped = literal.replace(b"\\", b"\\\\").replace(b'"', b'\\"')
            pending += re.sub(rb'\{\d+\}$', b'', prefix) + b'"' + escaped + b'"'
            continue
        raw, pending = pending + (item or b""), b""
        if b"BODYSTRUCTURE" not in raw.upper():
            continue
        stack = [[]]
        for token in _TOKENS.findall(raw):
            if token == b"(":
                stack.append([])
            elif token == b")":
                if len(stack) == 1:
                    raise ValueError("unbalanced BODYSTRUCTURE")
                items = stack.pop()
                stack[-1].append(items)
            elif token.startswith(b'"'):
                stack[-1].append(re.sub(rb'\\(.)', rb'\1', token[1:-1]).decode("utf-8", "replace"))
            else:
                stack[-1].append(token.upper().decode("ascii", "replace"))
        if len(stack) != 1 or len(stack[0]) != 2:
            raise ValueError("incomplete BODYSTRUCTURE")
        attrs = stack[0][1]
        yield attrs[attrs.index("UID") + 1], attrs[attrs.index("BODYSTRUCTURE") + 1]
    if pending:
        raise ValueError("incomplete literal")


def _parameters(values):
    if not isinstance(values, list):
        return ""
    return "".join(f'; {key}="{quote(value)}"' for key, value in zip(values[::2], values[1::2]))


def _structure_files(parts, section=""):
    if isinstance(parts[0], list):
        for i, child in enumerate(parts, 1):
            if not isinstance(child, list):
                break
            yield from _structure_files(child, f"{section}.{i}" if section else str(i))
        return
    kind, subtype = parts[0].upper(), parts[1].upper()
    # After basic fields, text adds a line count; message/rfc822 adds envelope, body and line count.
    pos = 9 if kind == "TEXT" else 11 if (kind, subtype) == ("MESSAGE", "RFC822") else 8
    disp = parts[pos] if len(parts) > pos else None
    if not isinstance(disp, list) and not isinstance(parts[2], list):
        return
    part = EmailMessage()
    part["Content-Type"] = f"{kind}/{subtype}" + _parameters(parts[2])
    if isinstance(disp, list):
        part["Content-Disposition"] = disp[0] + _parameters(disp[1])
    file = _file(part, section)
    if file:
        yield file


def _folders(w, conn, gmail):
    status, listing = conn.list()
    if status != "OK":
        raise w.WicketError("无法列出邮件文件夹")
    folders = {}
    for raw in listing:
        match = w._LIST_RE.match(raw.decode("utf-8", "replace")) if isinstance(raw, bytes) else None
        if match and "\\noselect" not in match["flags"].lower():
            name = w.utf7_decode(match["name"].strip().strip('"'))
            folders[name] = match["flags"].lower().split()
    if gmail and any("\\all" in flags for flags in folders.values()):
        # Gmail's labels overlap. Scan INBOX, the rest of All Mail, Junk and Trash once.
        return [("INBOX", False)] + [(name, "\\all" in flags) for name, flags in folders.items()
                                      if {"\\all", "\\junk", "\\trash"}.intersection(flags)]
    return [(name, False) for name in sorted(folders, key=lambda n: n.upper() != "INBOX")]


def _imap_page(w, acc, cursor):
    state = json.loads(cursor) if cursor else {}
    gmail = acc.get("gmail", False)
    with w.ImapSession(acc) as conn:
        folders = state.get("folders") or _folders(w, conn, gmail)
        if not folders:
            raise w.WicketError("未找到可读取的邮件文件夹")
        folder, rest = folders[0]
        w.imap_select(conn, folder, readonly=True)
        args = ["X-GM-RAW", w._imap_quote("has:attachment" + (" -in:inbox" if rest else ""))] if gmail else ["ALL"]
        status, data = conn.uid("SEARCH", None, *args)
        if status != "OK":
            raise w.WicketError("无法搜索附件，请重试")
        before = state.get("before")
        uids = sorted((int(v) for v in (data[0] or b"").split()), reverse=True)
        if before:
            uids = [v for v in uids if v < before]
        page = [str(v) for v in uids[:150]]
        next_page = {"folders": folders, "before": int(page[-1])} if len(uids) > len(page) else (
            {"folders": folders[1:]} if len(folders) > 1 else {})
        candidates = {}
        if page:
            status, data = conn.uid("FETCH", ",".join(page), "(UID BODYSTRUCTURE)")
            if status != "OK":
                raise w.WicketError("获取附件信息失败，请重试")
            for uid, structure in _structures(data):
                files = list(_structure_files(structure))
                if files:
                    candidates[uid] = files
        headers = w.imap_fetch_headers(conn, [uid for uid in page if uid in candidates])
        messages = [{"channel": "imap", "account": acc["key"], "folder": folder, "uid": row["uid"],
                     "subject": row["subject"], "sender": row["sender"], "date": row["date"], "read": row["read"],
                     "attachments": candidates[row["uid"]]} for row in headers]
        return _result(messages, json.dumps(next_page) if next_page else "", len(page))


def scan(w, acc, cursor: str = ""):
    handler = {"imap": _imap_page, "lark": _lark_page, "agently": _agently_page}.get(acc["channel"])
    if not handler:
        raise w.WicketError("此邮箱暂不支持附件索引")
    try:
        page = handler(w, acc, cursor)
        if page["cursor"] is None or (cursor and page["cursor"] == cursor):
            raise w.WicketError("附件列表无法翻页，请重试")
        return page
    except (ValueError, IndexError, KeyError, TypeError, AttributeError, RecursionError) as exc:
        raise w.WicketError("无法解析附件信息，请重试") from exc


def save_stream(error_type, filename, stream, size=None, *, directory=None):
    name = re.sub(r'[\\/:\x00-\x1f\u202a-\u202e]', "_", filename).strip(" .") or "attachment"
    directory = directory or Path.home() / "Downloads"
    try:
        if directory.is_symlink():
            raise error_type("下载文件夹路径无效")
        directory.mkdir(exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=directory) as tmp:
            shutil.copyfileobj(stream, tmp)
            tmp.flush()
            if size is not None and str(size).isdigit() and tmp.tell() != int(size):
                raise error_type("附件下载不完整，请重试")
            dest = directory / name
            for i in range(1000):
                target = dest if not i else dest.with_name(f"{dest.stem} ({i}){dest.suffix}")
                try:
                    os.link(tmp.name, target)
                    return target.name
                except FileExistsError:
                    continue
    except OSError:
        raise error_type("无法保存附件，请检查网络和下载文件夹权限") from None
    raise error_type("下载文件夹内同名文件过多")


def _imap_download(w, acc, uid, folder, section, directory):
    if not re.fullmatch(r"[1-9]\d*", uid) or not re.fullmatch(r"[1-9]\d*(?:\.[1-9]\d*)*", section):
        raise w.WicketError("附件编号无效")
    with w.ImapSession(acc) as conn:
        w.imap_select(conn, folder, readonly=True)
        status, data = conn.uid("FETCH", uid, f"(UID BODY.PEEK[{section}.MIME] BODY.PEEK[{section}])")
    parts = {}
    for item in data or []:
        if isinstance(item, tuple):
            header = item[0].upper()
            if f"BODY[{section}.MIME]".encode() in header:
                parts["header"] = item[1]
            elif f"BODY[{section}]".encode() in header:
                parts["body"] = item[1]
    if status != "OK" or len(parts) != 2:
        raise w.WicketError("找不到此附件，请重新打开邮件")
    part = message_from_bytes(parts["header"].rstrip() + b"\r\n\r\n" + parts["body"], policy=policy.default)
    file = _file(part, section)
    if not file:
        raise w.WicketError("此邮件中没有该附件")
    payload = part.get_payload(decode=True)
    if payload is None and part.is_multipart():
        payload = parts["body"]
    return save_stream(w.WicketError, file["filename"], BytesIO(payload), directory=directory)


def _agently_download(w, uid, attachment_id, directory):
    if attachment_id.startswith("large:"):
        raise w.WicketError("超大附件请在 Agent Mail 原邮件中下载")
    with tempfile.TemporaryDirectory() as temp:
        result = w.run_agently(["attachment", "+download", "--msg", uid, "--att", attachment_id], cwd=temp)
        target = Path(temp) / result["saved_to"]
        if target.is_symlink() or target.resolve().parent != Path(temp).resolve() or not target.is_file():
            raise w.WicketError("无法确认附件保存位置")
        with target.open("rb") as stream:
            return save_stream(w.WicketError, target.name, stream, result.get("size"), directory=directory)


def download(w, acc, uid, folder, attachment_id, original_name: str = "", *, directory=None) -> str:
    if acc["channel"] == "lark":
        data = _lark_metadata(w, acc, [uid]).get(uid, {})
        return w.save_lark_attachment(acc, {"uid": uid, "attachments": lark_files(data)}, attachment_id, directory=directory)
    if acc["channel"] == "imap":
        return _imap_download(w, acc, uid, folder, attachment_id, directory)
    if acc["channel"] == "agently":
        return _agently_download(w, uid, attachment_id, directory)
    raise w.WicketError("此邮箱暂不支持下载附件")


PREVIEW_TYPES = frozenset("pdf png jpg jpeg gif webp heic heif tif tiff bmp doc docx xls xlsx ppt pptx csv".split())


def quicklook(error_type, file: Path, *, temporary=False):
    if sys.platform != "darwin":
        raise error_type("此系统不支持快速查看，请下载后打开")
    if file.suffix[1:].lower() not in PREVIEW_TYPES:
        raise error_type("此格式暂不支持预览，请下载后打开")
    if file.is_symlink() or not file.is_file() or not file.stat().st_size:
        raise error_type("文件为空或已移动，请重新下载")
    command = ["/usr/bin/qlmanage", "-p", str(file)]
    if temporary:
        # 只把私有目录里的副本交给清理进程。路径作为参数传递，不拼入脚本。
        command = ["/bin/sh", "-c", """
            /usr/bin/qlmanage -p "$1"
            result=$?
            /bin/rm -f "$1"
            /bin/rmdir "$2"
            exit "$result"
        """, "wicket-quicklook", str(file), str(file.parent)]
    try:
        process = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                   stderr=subprocess.DEVNULL, start_new_session=True)
        if process.wait(timeout=0.25):
            raise error_type("无法打开快速查看，请下载后打开")
    except subprocess.TimeoutExpired:
        return
    except OSError:
        raise error_type("无法启动快速查看，请下载后打开") from None


def preview(w, acc, uid, folder, attachment_id):
    directory = Path(tempfile.mkdtemp(prefix="wicket-preview-"))
    try:
        name = download(w, acc, uid, folder, attachment_id, directory=directory)
        if not name or Path(name).name != name:
            raise w.WicketError("附件文件名无效")
        quicklook(w.WicketError, directory / name, temporary=True)
    except BaseException:
        shutil.rmtree(directory, ignore_errors=True)
        raise
