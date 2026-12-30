"""「我的回信」单测：认回复类、认对方已回、对上 Agent 代发草稿，以及飞书通道端到端（假 lark-cli）。

全部是虚构地址和内容。运行：python3 -I -m unittest discover -s tests -v
"""
import io
import json
import os
import stat
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import wicket_replies as wr  # noqa: E402

from test_wicket import load_module  # noqa: E402

ME = "me@corp.example"
PARTNER = "Partner <alice@partner.example>"


class IsReplyTests(unittest.TestCase):
    def test_subject_prefixes(self):
        for s in ("Re: 合作方案", "RE：合作方案", "re:hi", "回复：合作方案", "回复: 合作方案", "答复：报价", "Re[2]: 进度", "  Re: 空格开头"):
            self.assertTrue(wr.is_reply(s), s)

    def test_not_reply(self):
        for s in ("合作方案", "Fwd: 合作方案", "转发：合作方案", "Report: Q4", "Regarding the plan", "回复率周报", ""):
            self.assertFalse(wr.is_reply(s), s)

    def test_headers_make_it_a_reply_even_without_prefix(self):
        self.assertTrue(wr.is_reply("合作方案", in_reply_to="<a1@partner.example>"))
        self.assertTrue(wr.is_reply("合作方案", references="<a0@partner.example> <a1@partner.example>"))
        self.assertFalse(wr.is_reply("合作方案", in_reply_to="  ", references=""))

    def test_normalize_subject_strips_nested_prefixes(self):
        self.assertEqual(wr.normalize_subject("Re: 回复：Fwd:  合作  方案"), "合作 方案")
        self.assertEqual(wr.normalize_subject("RE: Hello"), wr.normalize_subject("hello"))


class FindReplyTests(unittest.TestCase):
    SENT = {"date": "2026-12-21T10:00:00+08:00", "subject": "Re: 合作方案", "to": PARTNER,
            "message_id": "<s1@corp.example>"}

    def test_reply_by_subject_and_participant(self):
        inbox = [{"date": "2026-12-21T12:00:00+08:00", "sender": PARTNER, "subject": "回复：合作方案", "uid": "9"}]
        self.assertEqual(wr.find_reply(self.SENT, inbox, [ME])["uid"], "9")

    def test_reply_by_references_even_if_subject_changed(self):
        inbox = [{"date": "2026-12-21T12:00:00+08:00", "sender": "Bob <bob@partner.example>", "subject": "新话题",
                  "references": "<x@partner.example> <S1@corp.example>", "uid": "7"}]
        self.assertEqual(wr.find_reply(self.SENT, inbox, [ME])["uid"], "7")

    def test_earlier_mail_is_not_a_reply(self):
        inbox = [{"date": "2026-12-21T09:00:00+08:00", "sender": PARTNER, "subject": "合作方案", "uid": "1"}]
        self.assertIsNone(wr.find_reply(self.SENT, inbox, [ME]))

    def test_own_mail_is_not_a_reply(self):
        inbox = [{"date": "2026-12-21T12:00:00+08:00", "sender": f"Me <{ME}>", "subject": "Re: 合作方案",
                  "in_reply_to": "<s1@corp.example>", "uid": "2"}]
        self.assertIsNone(wr.find_reply(self.SENT, inbox, [ME]))

    def test_same_subject_from_stranger_is_not_a_reply(self):
        inbox = [{"date": "2026-12-21T12:00:00+08:00", "sender": "x@other.example", "subject": "Re: 合作方案", "uid": "3"}]
        self.assertIsNone(wr.find_reply(self.SENT, inbox, [ME]))

    def test_picks_earliest_reply_and_handles_timezones(self):
        inbox = [{"date": "2026-12-21T06:00:00+00:00", "sender": PARTNER, "subject": "Re: 合作方案", "uid": "late"},
                 {"date": "Mon, 21 Dec 2026 11:00:00 +0800", "sender": PARTNER, "subject": "Re: 合作方案", "uid": "early"}]
        self.assertEqual(wr.find_reply(self.SENT, inbox, [ME])["uid"], "early")

    def test_bad_dates_are_ignored(self):
        self.assertIsNone(wr.find_reply({**self.SENT, "date": ""}, [{"date": "2026-12-22", "sender": PARTNER,
                                                                     "subject": "Re: 合作方案"}], [ME]))


def _sent(uid, subject, date, to=PARTNER, **kw):
    return {"account": ME, "channel": "imap", "uid": uid, "folder": "Sent", "date": date, "subject": subject, "to": to, **kw}


class AssembleTests(unittest.TestCase):
    def result(self, sent, inbox=()):
        return {"account": ME, "channel": "imap", "self": [ME], "sent": list(sent), "inbox": list(inbox)}

    def test_only_replies_sorted_newest_first_with_status(self):
        res = self.result(
            [_sent("1", "Re: 合作方案", "2026-12-21T10:00:00+08:00"),
             _sent("2", "周报", "2026-12-21T11:00:00+08:00"),
             _sent("3", "回复：报价", "2026-12-20T10:00:00+08:00")],
            [{"date": "2026-12-21T12:00:00+08:00", "sender": PARTNER, "subject": "Re: 合作方案", "uid": "90", "folder": "INBOX"}])
        rows = wr.assemble([res], [])
        self.assertEqual([r["uid"] for r in rows], ["1", "3"])
        self.assertTrue(rows[0]["replied"])
        self.assertEqual(rows[0]["reply"]["uid"], "90")
        self.assertFalse(rows[1]["replied"])
        self.assertIsNone(rows[1]["agent"])

    def test_include_all_keeps_new_mail_and_new_drafts(self):
        res = self.result([_sent("1", "Re: 合作方案", "2026-12-21T10:00:00+08:00"),
                           _sent("2", "周报", "2026-12-21T11:00:00+08:00")])
        draft = {"id": "d_n1", "agent": "codex", "from": ME, "to": "x@y.example", "subject": "新邮件",
                 "status": "pending", "created": "2026-12-21T12:00:00+08:00"}
        rows = wr.assemble([res], [draft], include_all=True)
        self.assertEqual([(r["uid"], r["is_reply"]) for r in rows], [(None, False), ("2", False), ("1", True)])
        self.assertEqual(rows[0]["agent"]["status"], "pending")

    def test_agent_sent_draft_is_marked_on_mailbox_row(self):
        res = self.result([_sent("1", "Re: 合作方案", "2026-12-21T10:00:05+08:00")])
        draft = {"id": "d_abc123", "agent": "codex", "from": ME, "to": "alice@partner.example", "subject": "Re: 合作方案",
                 "status": "sent", "created": "2026-12-21T09:58:00+08:00", "decided": "2026-12-21T10:00:00+08:00"}
        rows = wr.assemble([res], [draft])
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["agent"], {"name": "codex", "draft_id": "d_abc123", "status": "sent"})

    def test_pending_and_unmatched_gate_drafts_become_rows(self):
        res = self.result([], [{"date": "2026-12-21T09:00:00+08:00", "sender": PARTNER, "subject": "Re: 报价", "uid": "5"}])
        drafts = [
            {"id": "d_p1", "agent": "claude", "from": ME, "to": "alice@partner.example", "subject": "回复：合作方案",
             "status": "pending", "created": "2026-12-21T11:00:00+08:00"},
            {"id": "d_s1", "agent": "codex", "from": ME, "to": "alice@partner.example", "subject": "Re: 报价",
             "status": "sent", "created": "2026-12-20T08:00:00+08:00", "decided": "2026-12-20T08:30:00+08:00"},
            {"id": "d_n1", "agent": "codex", "from": ME, "to": "x@y.example", "subject": "新邮件",
             "status": "pending", "created": "2026-12-21T11:00:00+08:00"},
            {"id": "d_r1", "agent": "codex", "from": ME, "to": "x@y.example", "subject": "Re: 不发了",
             "status": "rejected", "created": "2026-12-21T11:00:00+08:00"},
            {"id": "d_o1", "agent": "codex", "from": "other@else.example", "to": "x@y.example", "subject": "Re: 别的账号",
             "status": "pending", "created": "2026-12-21T11:00:00+08:00"},
        ]
        rows = wr.assemble([res], drafts)
        self.assertEqual([r["agent"]["draft_id"] for r in rows], ["d_p1", "d_s1"])
        pending, sent = rows
        self.assertEqual(pending["agent"]["status"], "pending")
        self.assertIsNone(pending["replied"])
        self.assertIsNone(pending["uid"])
        self.assertEqual(pending["source"], "gate")
        self.assertTrue(sent["replied"])  # 对方 12-21 回了 12-20 Agent 代发的那封

    def test_errors_go_last_and_limit_applies(self):
        res = self.result([_sent(str(i), f"Re: 第 {i} 封", f"2026-12-{10 + i:02d}T10:00:00+08:00") for i in range(5)])
        rows = wr.assemble([{"account": "x@y.example", "error": "登录失败"}, res], [], limit=2)
        self.assertEqual([r.get("uid") for r in rows[:2]], ["4", "3"])
        self.assertEqual(rows[-1], {"account": "x@y.example", "error": "登录失败"})

    def test_load_gate_drafts_skips_broken_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(wr.load_gate_drafts(Path(tmp)), [])
            (Path(tmp) / "drafts").mkdir()
            (Path(tmp) / "drafts" / "d_ok1.json").write_text(json.dumps({"id": "d_ok1", "status": "pending"}))
            (Path(tmp) / "drafts" / "d_bad.json").write_text("{nope")
            self.assertEqual([d["id"] for d in wr.load_gate_drafts(Path(tmp))], ["d_ok1"])


class FakeImapConn:
    def __init__(self, lines):
        self.lines = lines

    def list(self):
        return "OK", [ln.encode() for ln in self.lines]


class ImapSentFolderTests(unittest.TestCase):
    def setUp(self):
        self.mc = load_module()

    def test_special_use_flag_wins(self):
        conn = FakeImapConn(['(\\HasNoChildren) "/" "INBOX"', '(\\HasNoChildren \\Sent) "/" "&XfJT0ZAB-"',
                             '(\\HasNoChildren) "/" "Sent"'])
        self.assertEqual(self.mc.imap_sent_folder(conn), "已发送")

    def test_falls_back_to_common_names(self):
        conn = FakeImapConn(['(\\HasNoChildren) "/" "INBOX"', '(\\HasNoChildren) "/" "Sent Messages"'])
        self.assertEqual(self.mc.imap_sent_folder(conn), "Sent Messages")
        self.assertIsNone(self.mc.imap_sent_folder(FakeImapConn(['(\\HasNoChildren) "/" "INBOX"'])))


FAKE_LARK = r'''#!/usr/bin/env python3
import json, sys
argv = sys.argv[1:]
args = [a for i, a in enumerate(argv) if a not in ("--profile", "--as") and argv[i - 1] not in ("--profile", "--as")]
def ok(data):
    print(json.dumps({"ok": True, "data": data})); sys.exit(0)
if args[:2] == ["mail", "+triage"]:
    flt = json.loads(args[args.index("--filter") + 1])
    if flt["folder_id"] == "SENT":
        msgs = [{"message_id": "s1", "date": "Mon, 21 Dec 2026 10:00:00 +0800", "from": "Me <me@corp.example>", "subject": "Re: 合作方案"},
                {"message_id": "s2", "date": "Mon, 21 Dec 2026 09:00:00 +0800", "from": "Me <me@corp.example>", "subject": "季度计划"},
                {"message_id": "s3", "date": "Sun, 20 Dec 2026 09:00:00 +0800", "from": "Me <me@corp.example>", "subject": "报价单"}]
    else:
        msgs = [{"message_id": "i1", "date": "Mon, 21 Dec 2026 12:00:00 +0800", "from": "Alice <alice@partner.example>", "subject": "回复：合作方案"}]
    print(json.dumps({"messages": msgs})); sys.exit(0)
if args[:2] == ["mail", "+messages"]:
    assert "--html=false" in args
    ids = args[args.index("--message-ids") + 1].split(",")
    people = {"s1": "alice@partner.example", "s2": "team@corp.example", "s3": "bob@vendor.example"}
    irt = {"s3": "<v1@vendor.example>"}
    ok({"messages": [{"message_id": i, "to": [{"mail_address": people[i]}], "cc": [], "in_reply_to": irt.get(i, ""),
                      "references": [], "smtp_message_id": f"<{i}@corp.example>"} for i in ids]})
print(json.dumps({"ok": False, "error": {"type": "validation", "message": "unknown " + " ".join(args)}})); sys.exit(1)
'''


class LarkRepliesEndToEnd(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        fake = root / "lark-cli"
        fake.write_text(FAKE_LARK)
        fake.chmod(fake.stat().st_mode | stat.S_IXUSR)
        (root / "lark.json").write_text(json.dumps({"profiles": {"corp": {"email": ME, "brand": "feishu"}}}))
        (root / "gate" / "drafts").mkdir(parents=True)
        (root / "gate" / "drafts" / "d_q1.json").write_text(json.dumps({
            "id": "d_q1", "agent": "claude", "from": ME, "to": "carol@client.example", "subject": "Re: 发票",
            "status": "pending", "created": "2026-12-21T13:00:00+08:00"}))
        self.env = patch.dict(os.environ, {"WICKET_LARK_BIN": str(fake), "WICKET_LARK_CONFIG": str(root / "lark.json"),
                                           "WICKET_GATE_DIR": str(root / "gate"), "WICKET_CHANNELS": "lark",
                                           "WICKET_SERVE": "0"})
        self.env.start()
        self.mc = load_module()

    def tearDown(self):
        self.env.stop()
        self.tmp.cleanup()

    def test_lark_sent_replies_with_status_and_pending_agent_draft(self):
        buf = io.StringIO()
        with redirect_stdout(buf):
            self.assertEqual(self.mc.main(["replies", "--json"]), 0)
        rows = json.loads(buf.getvalue())
        self.assertEqual([r["uid"] for r in rows], [None, "s1", "s3"])
        pending, s1, s3 = rows
        self.assertEqual(pending["agent"]["status"], "pending")
        self.assertEqual(s1["to"], "alice@partner.example")
        self.assertEqual((s1["channel"], s1["folder"], s1["account"]), ("lark", "sent", ME))
        self.assertTrue(s1["replied"])
        self.assertEqual(s1["reply"]["uid"], "i1")
        self.assertFalse(s3["replied"])  # 主题不带 Re:，靠 In-Reply-To 认出是回复

    def test_all_flag_lists_every_sent_mail(self):
        buf = io.StringIO()
        with redirect_stdout(buf):
            self.assertEqual(self.mc.main(["replies", "--all", "--json"]), 0)
        self.assertEqual([r["uid"] for r in json.loads(buf.getvalue())], [None, "s1", "s2", "s3"])


if __name__ == "__main__":
    unittest.main()
