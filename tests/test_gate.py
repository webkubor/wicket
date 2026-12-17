import importlib.machinery
import importlib.util
import io
import json
import os
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "wicket-gate"


def load_gate():
    loader = importlib.machinery.SourceFileLoader("wicket_gate_under_test", str(SCRIPT))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


MAILBOX = {
    "a@163.com": [
        {"account": "a@163.com", "channel": "imap", "uid": "1", "sender": "GitHub <noreply@github.com>",
         "subject": "你的验证码", "read": False},
        {"account": "a@163.com", "channel": "imap", "uid": "2", "sender": "Bank <bank@example.com>",
         "subject": "账单", "read": False},
    ],
    "b@gmail.com": [
        {"account": "b@gmail.com", "channel": "imap", "uid": "9", "sender": "Friend <f@x.com>",
         "subject": "hi", "read": True},
    ],
}


class FakeWicket:
    def __init__(self):
        self.calls = []
        self.fail_send = None

    def __call__(self, args):
        self.calls.append(list(args))
        cmd = args[0]
        acc = args[args.index("--account") + 1] if "--account" in args else None
        if cmd == "accounts":
            return [{"email": e, "channel": "imap"} for e in MAILBOX]
        if cmd in ("list", "search", "codes"):
            return [dict(r) for r in MAILBOX[acc]]
        if cmd == "read":
            uid = args[args.index("--uid") + 1]
            row = next(r for r in MAILBOX[acc] if r["uid"] == uid)
            return {**row, "body": "SECRET BODY 482913", "codes": ["482913"]}
        if cmd == "mark":
            return {"ok": True, "read": "--read" in args}
        if cmd == "send":
            if self.fail_send:
                raise self.gate.GateError(self.fail_send)
            return {"ok": True}
        raise AssertionError(args)


class GateTestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.env = {k: os.environ.get(k) for k in ("WICKET_GATE_DIR", "WICKET_GATE_NOTIFY")}
        os.environ["WICKET_GATE_DIR"] = self.tmp.name
        os.environ["WICKET_GATE_NOTIFY"] = "0"
        self.g = load_gate()
        self.fake = FakeWicket()
        self.fake.gate = self.g
        self.g.run_wicket = self.fake
        self.tools = self.g.AgentTools("bot")

    def tearDown(self):
        for k, v in self.env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        self.tmp.cleanup()

    def audit_decisions(self):
        return [(e["agent"], e["tool"], e["decision"]) for e in self.g.read_audit()]


class RequestGrantTests(GateTestCase):
    def test_request_then_approve_creates_active_grant(self):
        req = self.g.create_request("bot", ["A@163.com"], ["read"], "找验证码", 2)
        self.assertEqual(req["accounts"], ["a@163.com"])
        self.assertEqual([r["id"] for r in self.g.pending_requests()], [req["id"]])
        grant = self.g.approve(req["id"], 5)
        self.assertEqual(grant["status"], "active")
        self.assertEqual(self.g.pending_requests(), [])
        hours = (self.g.parse_iso(grant["expires"]) - self.g.parse_iso(grant["created"])) / timedelta(hours=1)
        self.assertEqual(hours, 5)
        with self.assertRaises(self.g.GateError):
            self.g.approve(req["id"])

    def test_identical_pending_request_is_deduplicated(self):
        a = self.g.create_request("bot", "a@163.com", "read", "x")
        b = self.g.create_request("bot", "a@163.com", "read", "again")
        self.assertEqual(a["id"], b["id"])

    def test_request_validation(self):
        for kwargs in ({"reason": ""}, {"actions": ["delete"]}, {"accounts": []}, {"hours": 0}):
            args = {"agent": "bot", "accounts": ["a@163.com"], "actions": ["read"], "reason": "r", **kwargs}
            with self.assertRaises(self.g.GateError):
                self.g.create_request(**args)

    def test_deny_and_revoke_and_expiry(self):
        req = self.g.create_request("bot", "a@163.com", "read", "r")
        self.g.deny(req["id"])
        self.assertEqual(self.g.pending_requests(), [])
        grant = self.g.grant_direct("bot", "a@163.com", "read", 1)
        self.g.revoke(grant["id"])
        self.assertEqual(self.g.active_grants("bot"), [])
        grant = self.g.grant_direct("bot", "a@163.com", "read", 1)
        later = self.g.now() + timedelta(hours=2)
        self.assertEqual(self.g.grant_status(self.g._load("grants.json")[-1], later), "expired")
        self.assertEqual(self.g.active_grants("bot")[0]["id"], grant["id"])


class AgentToolTests(GateTestCase):
    def test_no_grant_is_denied_and_audited(self):
        with self.assertRaises(self.g.Denied):
            self.tools.list_messages()
        with self.assertRaises(self.g.Denied):
            self.tools.read_message("a@163.com", "1")
        self.assertEqual(self.fake.calls, [])
        self.assertIn(("bot", "read_message", "deny"), self.audit_decisions())

    def test_grants_are_per_agent(self):
        self.g.grant_direct("other", "*", "read")
        with self.assertRaises(self.g.Denied):
            self.tools.list_messages()

    def test_list_only_granted_accounts_and_filtered_rows(self):
        self.g.grant_direct("bot", "a@163.com", "read", sender="github.com")
        rows = self.tools.list_messages()
        self.assertEqual([r["uid"] for r in rows], ["1"])
        self.assertTrue(all(c[c.index("--account") + 1] == "a@163.com" for c in self.fake.calls))
        with self.assertRaises(self.g.Denied):
            self.tools.list_messages("b@gmail.com")

    def test_wildcard_expands_to_known_accounts(self):
        self.g.grant_direct("bot", "*", "read")
        rows = self.tools.list_messages(limit=500)
        self.assertEqual(sorted(r["uid"] for r in rows), ["1", "2", "9"])
        list_calls = [c for c in self.fake.calls if c[0] == "list"]
        self.assertTrue(all(c[c.index("--limit") + 1] == str(self.g.MAX_LIMIT) for c in list_calls))

    def test_read_outside_filter_is_denied_without_leaking_body(self):
        self.g.grant_direct("bot", "a@163.com", "read", sender="github.com")
        self.assertEqual(self.tools.read_message("a@163.com", "1")["codes"], ["482913"])
        with self.assertRaises(self.g.Denied) as ctx:
            self.tools.read_message("a@163.com", "2")
        self.assertNotIn("SECRET", str(ctx.exception))
        audit_text = (Path(self.tmp.name) / "audit.jsonl").read_text()
        self.assertNotIn("SECRET", audit_text)
        self.assertNotIn("482913", audit_text)

    def test_mark_needs_mark_action_and_respects_filter(self):
        self.g.grant_direct("bot", "a@163.com", "read")
        with self.assertRaises(self.g.Denied):
            self.tools.mark("a@163.com", "1")
        self.g.grant_direct("bot", "a@163.com", "mark", subject="验证码")
        self.assertEqual(self.tools.mark("a@163.com", "1", True), {"ok": True, "read": True})
        with self.assertRaises(self.g.Denied):
            self.tools.mark("a@163.com", "2", True)
        self.assertFalse(any(c[0] == "mark" and "2" in c for c in self.fake.calls))

    def test_draft_needs_grant_and_never_sends(self):
        with self.assertRaises(self.g.Denied):
            self.tools.create_draft(**{"from": "a@163.com", "to": "x@y.com", "subject": "s", "body": "b"})
        self.g.grant_direct("bot", "a@163.com", "draft")
        out = self.tools.create_draft(**{"from": "a@163.com", "to": "x@y.com", "subject": "s", "body": "b"})
        self.assertEqual(out["draft"]["status"], "pending")
        self.assertFalse(any(c[0] == "send" for c in self.fake.calls))
        self.assertEqual(self.tools.draft_status(out["draft"]["id"])["status"], "pending")
        with self.assertRaises(self.g.Denied):
            self.g.AgentTools("other").draft_status(out["draft"]["id"])


    def test_send_grant_sends_immediately_and_lists_in_sent(self):
        self.g.grant_direct("bot", "a@163.com", "send")
        out = self.tools.create_draft(**{"from": "a@163.com", "to": "x@y.com", "subject": "s", "body": "b"})
        self.assertEqual(out["draft"]["status"], "sent")
        self.assertEqual(out["draft"]["sent_by"], "bot")
        self.assertEqual(self.fake.calls[-1][:3], ["send", "--json", "--yes"])
        self.assertEqual(self.g.pending_drafts(), [])
        sent = self.g.sent_drafts()
        self.assertEqual([(d["id"], d["agent"], d["subject"]) for d in sent], [(out["draft"]["id"], "bot", "s")])
        self.assertIn(("bot", "send_draft", "allow"), self.audit_decisions())

    def test_send_grant_is_per_account_and_failure_leaves_draft(self):
        self.g.grant_direct("bot", "a@163.com", "send")
        with self.assertRaises(self.g.Denied):
            self.tools.create_draft(**{"from": "b@gmail.com", "to": "x@y.com", "subject": "s", "body": "b"})
        self.fake.fail_send = "SMTP 连不上"
        with self.assertRaises(self.g.GateError):
            self.tools.create_draft(**{"from": "a@163.com", "to": "x@y.com", "subject": "s", "body": "b"})
        self.assertEqual(self.g.pending_drafts()[0]["status"], "failed")
        self.assertEqual(self.g.sent_drafts(), [])

    def test_user_sent_draft_is_marked_user(self):
        draft = self.g.create_draft("bot", "a@163.com", "x@y.com", "", "主题", "正文")
        self.g.send_draft(draft["id"])
        self.assertEqual(self.g.sent_drafts()[0]["sent_by"], "user")

class RecipientFilterTests(GateTestCase):
    """授权限定「收件地址」：只放行发给这个转发地址的信。"""

    def setUp(self):
        super().setUp()
        self.rows = [
            {"account": "a@163.com", "channel": "imap", "uid": "1", "sender": "GitHub <noreply@github.com>",
             "subject": "给小V的", "to": "vex@example.dev", "alias": "vex@example.dev"},
            {"account": "a@163.com", "channel": "imap", "uid": "2", "sender": "Bank <bank@example.com>",
             "subject": "给本人的", "to": "a@163.com", "alias": ""},
            {"account": "a@163.com", "channel": "imap", "uid": "3", "sender": "Old <old@example.com>",
             "subject": "老通道没有收件地址"},
        ]
        gate, rows, calls = self.g, self.rows, self.fake.calls

        def fake(args, stdin=None):
            calls.append(list(args))
            if args[0] in ("list", "search"):
                if "--alias" in args:
                    want = args[args.index("--alias") + 1]
                    return [dict(r) for r in rows if want in r.get("to", "")]
                return [dict(r) for r in rows]
            if args[0] == "read":
                uid = args[args.index("--uid") + 1]
                return {**next(r for r in rows if r["uid"] == uid), "body": "正文"}
            raise AssertionError(args)

        gate.run_wicket = fake

    def grant(self, recipient):
        req = self.g.create_request("bot", "a@163.com", "read", "只看小V的信", 2, recipient=recipient)
        return self.g.approve(req["id"])

    def test_filter_is_stored_lowercased(self):
        grant = self.grant("Vex@Example.dev")
        self.assertEqual(grant["filter"], {"sender": "", "subject": "", "recipient": "vex@example.dev"})

    def test_list_fetches_by_alias_and_returns_only_matching(self):
        self.grant("vex@example.dev")
        got = self.tools.list_messages("a@163.com")
        self.assertEqual([r["uid"] for r in got], ["1"])
        self.assertIn("--alias", self.fake.calls[-1])

    def test_unrestricted_grant_alongside_keeps_normal_listing(self):
        self.grant("vex@example.dev")
        req = self.g.create_request("bot", "a@163.com", "read", "全部", 2)
        self.g.approve(req["id"])
        got = self.tools.list_messages("a@163.com")
        self.assertEqual([r["uid"] for r in got], ["1", "2", "3"])
        self.assertNotIn("--alias", self.fake.calls[-1])

    def test_read_denies_mail_to_other_address_or_without_recipient(self):
        self.grant("vex@example.dev")
        self.assertEqual(self.tools.read_message("a@163.com", "1")["body"], "正文")
        for uid in ("2", "3"):
            with self.assertRaises(self.g.Denied):
                self.tools.read_message("a@163.com", uid)

    def test_old_grant_without_recipient_field_still_matches(self):
        old = {"filter": {"sender": "github", "subject": ""}}
        self.assertTrue(self.g.matches(old, "GitHub <noreply@github.com>", "x"))
        self.assertFalse(self.g.has_filter({"filter": {"sender": "", "subject": ""}}))


class DraftTests(GateTestCase):
    def make(self):
        return self.g.create_draft("bot", "a@163.com", "x@y.com", "", "主题", "正文")

    def test_send_draft_runs_send_with_yes(self):
        draft = self.make()
        sent = self.g.send_draft(draft["id"])
        self.assertEqual(sent["status"], "sent")
        call = self.fake.calls[-1]
        self.assertEqual(call[:3], ["send", "--json", "--yes"])
        self.assertEqual(self.g.pending_drafts(), [])
        with self.assertRaises(self.g.GateError):
            self.g.send_draft(draft["id"])

    def test_send_failure_keeps_draft_retryable(self):
        draft = self.make()
        self.fake.fail_send = "SMTP 连不上"
        with self.assertRaises(self.g.GateError):
            self.g.send_draft(draft["id"])
        self.assertEqual(self.g.pending_drafts()[0]["status"], "failed")
        self.fake.fail_send = None
        self.assertEqual(self.g.send_draft(draft["id"])["status"], "sent")

    def test_reject_and_bad_ids(self):
        draft = self.make()
        self.g.reject_draft(draft["id"])
        self.assertEqual(self.g.pending_drafts(), [])
        for bad in ("../grants", "d_../../x", "x"):
            with self.assertRaises(self.g.GateError):
                self.g.load_draft(bad)


class McpTests(GateTestCase):
    def rpc(self, *messages):
        stdin = io.StringIO("".join(json.dumps(m) + "\n" for m in messages))
        stdout = io.StringIO()
        self.g.serve_mcp("bot", stdin, stdout)
        return [json.loads(line) for line in stdout.getvalue().splitlines()]

    def test_handshake_list_and_call(self):
        out = self.rpc(
            {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-03-26"}},
            {"jsonrpc": "2.0", "method": "notifications/initialized"},
            {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
            {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "list_messages", "arguments": {}}},
            {"jsonrpc": "2.0", "id": 4, "method": "tools/call",
             "params": {"name": "request_access",
                        "arguments": {"accounts": ["a@163.com"], "actions": ["read"], "reason": "找验证码"}}},
            {"jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": {"name": "send_mail", "arguments": {}}},
            {"jsonrpc": "2.0", "id": 6, "method": "nope"},
        )
        self.assertEqual([m["id"] for m in out], [1, 2, 3, 4, 5, 6])
        self.assertEqual(out[0]["result"]["protocolVersion"], "2025-03-26")
        names = {t["name"] for t in out[1]["result"]["tools"]}
        self.assertIn("create_draft", names)
        self.assertNotIn("send", " ".join(names))
        self.assertTrue(out[2]["result"]["isError"])
        self.assertIn("request_access", out[2]["result"]["content"][0]["text"])
        self.assertFalse(out[3]["result"]["isError"])
        self.assertEqual(len(self.g.pending_requests("bot")), 1)
        self.assertTrue(out[4]["result"]["isError"])
        self.assertEqual(out[5]["error"]["code"], -32601)

    def test_unknown_argument_rejected(self):
        out = self.rpc({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                        "params": {"name": "my_access", "arguments": {"agent": "user"}}})
        self.assertTrue(out[0]["result"]["isError"])


if __name__ == "__main__":
    unittest.main()
