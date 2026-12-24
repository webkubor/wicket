"""IMAP 直连通道单测：不连真实服务器、不读真实凭据。

运行：python3 -I -m unittest discover -s tests -v
"""
import base64
import email
import email.policy
import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from test_wicket import load_module


def imap_acc(mc, **extra):
    acc = {
        "key": "me@163.com", "email": "me@163.com", "display": "me@163.com", "kind": "imap",
        "channel": "imap", "provider": "163", "secret": "secret://email/test",
        "imap_host": "imap.163.com", "imap_port": 993, "smtp_host": "smtp.163.com",
        "smtp_port": 465, "imap_id": True,
    }
    acc.update(extra)
    return acc


class FakeConn:
    """记录调用的假 IMAP 连接，按命令返回预设数据。"""

    def __init__(self, responses=None):
        self.calls = []
        self.responses = responses or {}
        self.literal = None

    def login(self, user, password):
        self.calls.append(("login", user, bool(password)))

    def _simple_command(self, name, *args):
        self.calls.append(("cmd", name) + args)
        return "OK", [b""]

    def select(self, mailbox, readonly=True):
        self.calls.append(("select", mailbox, readonly))
        return "OK", [b"3"]

    def uid(self, command, *args):
        self.calls.append(("uid", command) + args)
        return self.responses.get(command, ("OK", [b""]))

    def status(self, mailbox, items):
        self.calls.append(("status", mailbox, items))
        return "OK", [b'"INBOX" (MESSAGES 42 UNSEEN 7)']

    def logout(self):
        self.calls.append(("logout",))


HEADERS = (
    b"From: =?UTF-8?B?5byg5LiJ?= <zs@example.org>\r\n"
    b"Subject: =?UTF-8?B?6aqM6K+B56CB?=\r\n"
    b"Date: Mon, 07 Dec 2026 09:12:03 +0800\r\n\r\n"
)


class ConfigTests(unittest.TestCase):
    def setUp(self):
        self.mc = load_module()

    def write_config(self, data):
        tmp = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8")
        json.dump(data, tmp)
        tmp.close()
        self.addCleanup(os.unlink, tmp.name)
        self.mc.IMAP_CONFIG = Path(tmp.name)

    def test_provider_presets_fill_servers(self):
        self.write_config({"accounts": [
            {"email": "a@gmail.com", "secret": "secret://email/g"},
            {"email": "b@163.com", "secret": "secret://email/n"},
        ]})
        gmail, netease = self.mc.load_imap_config()
        self.assertEqual((gmail["imap_host"], gmail["smtp_host"]), ("imap.gmail.com", "smtp.gmail.com"))
        self.assertFalse(gmail["imap_id"])
        self.assertEqual(netease["imap_host"], "imap.163.com")
        self.assertTrue(netease["imap_id"], "网易系必须发 IMAP ID")

    def test_missing_secret_is_rejected(self):
        self.write_config([{"email": "a@gmail.com"}])
        with self.assertRaises(self.mc.WicketError):
            self.mc.load_imap_config()

    def test_unknown_domain_needs_explicit_host(self):
        self.write_config([{"email": "a@corp.example", "secret": "secret://x"}])
        with self.assertRaises(self.mc.WicketError):
            self.mc.load_imap_config()

    def test_missing_config_means_no_imap_accounts(self):
        self.mc.IMAP_CONFIG = Path("/nonexistent/wicket.json")
        self.assertEqual(self.mc.load_imap_config(), [])

    def test_channels_env_limits_enumeration(self):
        self.write_config([{"email": "a@gmail.com", "secret": "secret://email/g"}])
        with patch.dict(os.environ, {"WICKET_CHANNELS": "imap"}), \
                patch.object(self.mc, "apple_accounts") as apple, \
                patch.object(self.mc, "chrome_accounts") as chrome:
            accounts = self.mc.collect_accounts()
        apple.assert_not_called()
        chrome.assert_not_called()
        self.assertEqual([a["channel"] for a in accounts], ["imap"])

    def test_imap_wins_over_apple_mail_for_same_address(self):
        self.write_config([{"email": "a@gmail.com", "secret": "secret://email/g"}])
        with patch.dict(os.environ, {"WICKET_CHANNELS": "imap,mail"}), \
                patch.object(self.mc, "apple_accounts", return_value=[{"name": "谷歌", "user": "a@gmail.com"}]):
            accounts = self.mc.collect_accounts()
        self.assertEqual(len(accounts), 1)
        self.assertEqual(accounts[0]["channel"], "imap")

    def test_public_account_hides_secret_reference(self):
        public = self.mc.public_account(imap_acc(self.mc))
        self.assertNotIn("secret", public)
        self.assertEqual(public["channel"], "imap")


class SecretTests(unittest.TestCase):
    def setUp(self):
        self.mc = load_module()

    def test_stderr_of_kyvault_is_discarded(self):
        from subprocess import CompletedProcess, DEVNULL
        with patch.object(self.mc.shutil, "which", return_value="/bin/kyvault"), \
                patch.object(self.mc.subprocess, "run",
                             return_value=CompletedProcess([], 0, "s3cret\n", None)) as run:
            self.assertEqual(self.mc.read_secret("secret://email/x"), "s3cret")
        self.assertEqual(run.call_args.kwargs["stderr"], DEVNULL, "kyvault 的 stderr 可能含明文，必须丢弃")

    def test_failure_message_does_not_contain_output(self):
        from subprocess import CompletedProcess
        with patch.object(self.mc.shutil, "which", return_value="/bin/kyvault"), \
                patch.object(self.mc.subprocess, "run", return_value=CompletedProcess([], 3, "s3cret", None)):
            with self.assertRaises(self.mc.WicketError) as ctx:
                self.mc.read_secret("secret://email/x")
        self.assertNotIn("s3cret", str(ctx.exception))


class SessionTests(unittest.TestCase):
    def setUp(self):
        self.mc = load_module()

    def test_netease_sends_imap_id_after_login(self):
        conn = FakeConn()
        with patch.object(self.mc.imaplib, "IMAP4_SSL", return_value=conn), \
                patch.object(self.mc, "read_secret", return_value="pw"):
            with self.mc.ImapSession(imap_acc(self.mc)):
                pass
        names = [c[0] if c[0] != "cmd" else c[1] for c in conn.calls]
        self.assertEqual(names[:2], ["login", "ID"])
        self.assertEqual(names[-1], "logout")

    def test_gmail_skips_imap_id(self):
        conn = FakeConn()
        with patch.object(self.mc.imaplib, "IMAP4_SSL", return_value=conn), \
                patch.object(self.mc, "read_secret", return_value="pw"):
            with self.mc.ImapSession(imap_acc(self.mc, imap_id=False)):
                pass
        self.assertNotIn("ID", [c[1] for c in conn.calls if c[0] == "cmd"])


class ImapOpsTests(unittest.TestCase):
    def setUp(self):
        self.mc = load_module()

    def run_with(self, conn, fn, *args):
        with patch.object(self.mc.imaplib, "IMAP4_SSL", return_value=conn), \
                patch.object(self.mc, "read_secret", return_value="pw"):
            return fn(*args)

    def test_list_returns_newest_first_with_decoded_headers(self):
        conn = FakeConn({
            "SEARCH": ("OK", [b"10 11 12"]),
            "FETCH": ("OK", [
                (b"1 (UID 12 FLAGS () BODY[HEADER.FIELDS (FROM TO SUBJECT DATE)] {99}", HEADERS), b")",
                (b"2 (UID 11 FLAGS (\\Seen) BODY[HEADER.FIELDS (FROM TO SUBJECT DATE)] {99}", HEADERS), b")",
            ]),
        })
        rows = self.run_with(conn, self.mc.imap_list, imap_acc(self.mc), "INBOX", 2)
        self.assertEqual([r["uid"] for r in rows], ["12", "11"])
        self.assertEqual(rows[0]["subject"], "验证码")
        self.assertIn("张三", rows[0]["sender"])
        self.assertFalse(rows[0]["read"])
        self.assertTrue(rows[1]["read"])
        self.assertTrue(rows[0]["date"].startswith("2026-12-07T09:12:03"))
        fetch = next(c for c in conn.calls if c[:2] == ("uid", "FETCH"))
        self.assertIn("BODY.PEEK", fetch[3], "列信不能顺手把邮件标成已读")

    def test_flags_after_literal_are_picked_up(self):
        conn = FakeConn({"FETCH": ("OK", [
            (b"1 (UID 12 BODY[HEADER.FIELDS (FROM TO SUBJECT DATE)] {99}", HEADERS), b" FLAGS (\\Seen))",
        ])})
        with patch.object(self.mc.imaplib, "IMAP4_SSL", return_value=conn):
            rows = self.mc.imap_fetch_headers(conn, ["12"])
        self.assertTrue(rows[0]["read"])

    def test_non_ascii_search_uses_utf8_literal(self):
        conn = FakeConn({"SEARCH": ("OK", [b"5"]), "FETCH": ("OK", [])})
        self.run_with(conn, self.mc.imap_list, imap_acc(self.mc), "INBOX", 5, "验证码", "subject")
        search = next(c for c in conn.calls if c[:2] == ("uid", "SEARCH"))
        self.assertEqual(search[2:], ("CHARSET", "UTF-8", "SUBJECT"))
        self.assertEqual(conn.literal, "验证码".encode("utf-8"))

    def test_netease_searches_locally_and_keeps_newest_first(self):
        hdr = lambda subject: (b"From: a@example.org\r\nSubject: " + subject + b"\r\nDate: Mon, 07 Dec 2026 09:00:00 +0800\r\n\r\n")
        conn = FakeConn({"SEARCH": ("OK", [b"1 2 3"]), "FETCH": ("OK", [
            (b"1 (UID 1 FLAGS () BODY[HEADER.FIELDS (FROM TO SUBJECT DATE)] {9}", hdr(b"Weekly digest")), b")",
            (b"2 (UID 2 FLAGS () BODY[HEADER.FIELDS (FROM TO SUBJECT DATE)] {9}", hdr(b"Other")), b")",
            (b"3 (UID 3 FLAGS () BODY[HEADER.FIELDS (FROM TO SUBJECT DATE)] {9}", hdr(b"weekly report")), b")",
        ])})
        acc = imap_acc(self.mc, server_search=False)
        rows = self.run_with(conn, self.mc.imap_list, acc, "INBOX", 5, "weekly", "subject")
        searches = [c for c in conn.calls if c[:2] == ("uid", "SEARCH")]
        self.assertEqual(searches[0][2:], (None, "ALL"), "163 不走服务器关键词搜索")
        self.assertEqual([r["uid"] for r in rows], ["3", "1"])

    def test_mark_uses_store_on_writable_mailbox(self):
        conn = FakeConn({"STORE": ("OK", [b""])})
        result = self.run_with(conn, self.mc.imap_mark, imap_acc(self.mc), "12", True)
        self.assertTrue(result["ok"])
        self.assertIn(("select", '"INBOX"', False), conn.calls)
        self.assertIn(("uid", "STORE", "12", "+FLAGS", "(\\Seen)"), conn.calls)

    def test_stats_parses_status(self):
        conn = FakeConn()
        st = self.run_with(conn, self.mc.imap_stats, imap_acc(self.mc), "INBOX")
        self.assertEqual((st["total"], st["unread"]), (42, 7))

    def test_read_extracts_body_html_and_codes(self):
        raw = (b"From: a@example.org\r\nSubject: Code\r\nDate: Mon, 07 Dec 2026 09:12:03 +0800\r\n"
               b"MIME-Version: 1.0\r\nContent-Type: text/html; charset=gb2312\r\n\r\n"
               + "<p>您的验证码是 482913，5 分钟内有效</p>".encode("gb2312"))
        conn = FakeConn({"FETCH": ("OK", [(b"1 (UID 12 BODY[] {10}", raw), b")"])})
        mail = self.run_with(conn, self.mc.imap_read, imap_acc(self.mc), "12")
        self.assertIn("482913", mail["body"])
        self.assertIn("<p>", mail["html"])
        self.assertEqual(mail["codes"], ["482913"])


class FolderNameTests(unittest.TestCase):
    def setUp(self):
        self.mc = load_module()

    def test_modified_utf7_roundtrip(self):
        for name in ("INBOX", "已发送", "A&B", "草稿箱/工作"):
            self.assertEqual(self.mc.utf7_decode(self.mc.utf7_encode(name)), name)
        self.assertEqual(self.mc.utf7_encode("A&B"), "A&-B")


class JsonCliTests(unittest.TestCase):
    def setUp(self):
        self.mc = load_module()

    def test_read_mark_stats_codes_send_accept_json(self):
        parser = self.mc.build_parser()
        self.assertTrue(parser.parse_args(["read", "--account", "a", "--uid", "1", "--json"]).json)
        self.assertTrue(parser.parse_args(["mark", "--account", "a", "--uid", "1", "--read", "--json"]).json)
        self.assertTrue(parser.parse_args(["stats", "--json"]).json)
        self.assertTrue(parser.parse_args(["codes", "--json"]).json)
        self.assertTrue(parser.parse_args(["send", "--from", "a", "--to", "b", "--subject", "s",
                                           "--body", "x", "--json"]).json)

    def test_send_from_imap_account_uses_its_smtp(self):
        acc = imap_acc(self.mc)
        with patch.object(self.mc, "collect_imap_only", return_value=[acc]), \
                patch.object(self.mc, "read_secret", return_value="pw"), \
                patch.object(self.mc.smtplib, "SMTP_SSL") as smtp:
            client = smtp.return_value.__enter__.return_value
            client.send_message.return_value = {}
            code = self.mc.main(["send", "--from", "me@163.com", "--to", "x@example.org",
                                 "--subject", "Hi", "--body", "Body", "--yes", "--json"])
        self.assertEqual(code, 0)
        self.assertEqual(smtp.call_args.args[:2], ("smtp.163.com", 465))
        client.login.assert_called_once_with("me@163.com", "pw")
        sent = client.send_message.call_args.args[0]
        self.assertEqual(sent.get_content_type(), "multipart/alternative")
        parts = {part.get_content_type(): part.get_content() for part in sent.iter_parts()}
        self.assertIn("Body", parts["text/plain"])
        self.assertIn("<p", parts["text/html"])

    def _send(self, extras, *flags):
        acc = imap_acc(self.mc)
        with patch.object(self.mc, "collect_imap_only", return_value=[acc]), \
                patch.object(self.mc, "read_secret", return_value="pw"), \
                patch.object(self.mc.sys, "stdin", io.StringIO(json.dumps(extras))), \
                patch.object(self.mc.smtplib, "SMTP_SSL") as smtp:
            client = smtp.return_value.__enter__.return_value
            client.send_message.return_value = {}
            code = self.mc.main(["send", "--from", "me@163.com", "--to", "x@example.org", "--subject", "Re: 你好",
                                 "--body", "正文", "--yes", "--json", "--extras-stdin", *flags])
        sent = client.send_message.call_args
        # 走一遍真正发送时的序列化，再按收件方的方式解析
        return code, (email.message_from_bytes(sent.args[0].as_bytes(), policy=email.policy.default) if sent else None), sent

    def test_reply_keeps_thread_even_with_very_long_ids(self):
        parent = "<" + "A" * 120 + "@mail.example.com>"
        code, got, sent = self._send({"in_reply_to": parent, "references": f"<root@x> <{'b' * 90}@y>"})
        self.assertEqual(code, 0)
        self.assertEqual(got["In-Reply-To"].split(), [parent])
        self.assertEqual(got["References"].split(), ["<root@x>", f"<{'b' * 90}@y>", parent])
        self.assertNotIn(b"References: =?", sent.args[0].as_bytes())
        self.assertEqual(got["Subject"], "Re: 你好")

    def test_reply_headers_drop_anything_that_is_not_a_message_id(self):
        _, got, _ = self._send({"in_reply_to": "<a@b>\r\nBcc: evil@example.org", "references": "junk <c@d>\nX-Evil: 1"})
        self.assertEqual(got["In-Reply-To"].split(), ["<a@b>"])
        self.assertEqual(got["References"].split(), ["<c@d>", "<a@b>"])
        self.assertIsNone(got["Bcc"])
        self.assertIsNone(got["X-Evil"])

    def test_attachments_arrive_intact_beside_the_body(self):
        data = bytes(range(256)) * 40
        _, got, _ = self._send({"attachments": [
            {"name": "../报价 单.pdf", "type": "application/pdf", "data": base64.b64encode(data).decode()},
            {"name": "空.txt", "type": "", "data": ""}]})
        self.assertEqual(got.get_content_type(), "multipart/mixed")
        files = list(got.iter_attachments())
        self.assertEqual([f.get_filename() for f in files], ["报价 单.pdf", "空.txt"])
        self.assertEqual(files[0].get_content(), data)
        self.assertEqual(files[1].get_content_type(), "application/octet-stream")
        self.assertIn("正文", got.get_body(("plain",)).get_content())
        self.assertIn("正文", got.get_body(("html",)).get_content())

    def test_bad_or_oversized_attachments_send_nothing(self):
        for extras in ({"attachments": [{"name": "a", "data": "不是 base64"}]}, {"attachments": [{"name": "a"}]}, []):
            code, _, sent = self._send(extras)
            self.assertNotEqual(code, 0)
            self.assertIsNone(sent)
        with patch.object(self.mc, "SEND_ATTACHMENTS_MAX", 3):
            code, _, sent = self._send({"attachments": [{"name": "a", "data": base64.b64encode(b"1234").decode()}]})
        self.assertNotEqual(code, 0)
        self.assertIsNone(sent)

    def test_read_returns_what_a_reply_needs(self):
        raw = (b"From: A <a@x.org>\r\nReply-To: Help <help@x.org>\r\nTo: me@163.com\r\nSubject: hi\r\n"
               b"Message-ID: <m2@x.org>\r\nReferences: <m0@x.org>\r\n <m1@x.org>\r\n\r\nbody\r\n")
        conn = FakeConn({"FETCH": ("OK", [(b"1 (UID 7 BODY[] {1}", raw), b")"])})
        with patch.object(self.mc, "ImapSession") as session:
            session.return_value.__enter__.return_value = conn
            mail = self.mc._imap_read(imap_acc(self.mc), "7")
        self.assertEqual((mail["reply_to"], mail["message_id"], mail["references"]),
                         ("help@x.org", "<m2@x.org>", "<m0@x.org> <m1@x.org>"))

    def test_send_turns_markdown_into_formatted_html(self):
        acc = imap_acc(self.mc)
        body = "# 周报\n\n**完成**了 `wicket`：\n\n- 第一条\n- 第二条\n\n> 原文引用"
        with patch.object(self.mc, "collect_imap_only", return_value=[acc]), \
                patch.object(self.mc, "read_secret", return_value="pw"), \
                patch.object(self.mc.smtplib, "SMTP_SSL") as smtp:
            client = smtp.return_value.__enter__.return_value
            client.send_message.return_value = {}
            self.mc.main(["send", "--from", "me@163.com", "--to", "x@example.org",
                          "--subject", "Hi", "--body", body, "--yes", "--json"])
        sent = client.send_message.call_args.args[0]
        parts = {part.get_content_type(): part.get_content() for part in sent.iter_parts()}
        self.assertIn("# 周报", parts["text/plain"])  # 纯文本那份保留原样
        html = parts["text/html"]
        for piece in ("<h1", "<strong>完成</strong>", "<code", "<ul", "<li", "<blockquote"):
            self.assertIn(piece, html)
        self.assertNotIn("**", html)


if __name__ == "__main__":
    unittest.main()
