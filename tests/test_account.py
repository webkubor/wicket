"""绑定邮箱（wicket account）单测：不连服务器、不碰真实钥匙串、kyvault 和配置。"""
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

from test_wicket import load_module


class AccountTests(unittest.TestCase):
    def setUp(self):
        self.mc = load_module()
        self.tmp = tempfile.TemporaryDirectory()
        self.mc.IMAP_CONFIG = Path(self.tmp.name) / "imap.json"
        self.logins = []
        self.secrets = {}
        self.good = {"me@gmail.com": "abcdabcdabcdabcd", "me@163.com": "AUTHCODE"}
        mc = self.mc

        def fake_verify(acc, password=None):
            pw = password if password is not None else self.secrets.get(acc["secret"])
            self.logins.append((acc["email"], acc["imap_host"], acc.get("imap_id")))
            if self.good.get(acc["email"]) != pw:
                hint = mc._guide(acc.get("provider")).get("hint", "")
                raise mc.WicketError(f"{acc['email']} 登录失败：AUTHENTICATIONFAILED。{hint}")

        def fake_kc_write(address, value):
            self.secrets[mc.keychain_ref(address)] = value

        def fake_kc_delete(address):
            return self.secrets.pop(mc.keychain_ref(address), None) is not None

        self.patches = [patch.object(mc, "verify_login", fake_verify),
                        patch.object(mc, "keychain_write", fake_kc_write),
                        patch.object(mc, "keychain_delete", fake_kc_delete),
                        patch.dict(os.environ, {"WICKET_CHANNELS": "imap"})]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.tmp.cleanup()

    def run_cmd(self, argv, stdin=""):
        out = io.StringIO()
        with patch("sys.stdin", io.StringIO(stdin)), redirect_stdout(out):
            code = self.mc.main(argv)
        return code, (json.loads(out.getvalue()) if out.getvalue().strip() else None)

    def config(self):
        return json.loads(self.mc.IMAP_CONFIG.read_text())["accounts"]

    def test_providers_have_guides_without_internal_hint(self):
        code, data = self.run_cmd(["account", "providers", "--json"])
        self.assertEqual(code, 0)
        self.assertEqual([p["id"] for p in data], ["gmail", "163", "126", "qq"])
        self.assertTrue(all(p["help_url"].startswith("https://") and p["steps"] for p in data))
        self.assertNotIn("hint", data[0])

    def test_add_verifies_then_stores_ref_only(self):
        code, data = self.run_cmd(["account", "add", "--json", "--email", "Me@Gmail.com"], "abcd abcd abcd abcd\n")
        self.assertEqual(code, 0)
        self.assertTrue(data["created"])
        self.assertEqual(data["account"]["email"], "me@gmail.com")
        self.assertNotIn("secret", data["account"])
        ref = "keychain://wicket/me@gmail.com"
        self.assertEqual(self.secrets, {ref: "abcdabcdabcdabcd"})
        self.assertEqual(self.config(), [{"email": "me@gmail.com", "provider": "gmail", "secret": ref}])
        self.assertNotIn("abcd", self.mc.IMAP_CONFIG.read_text())
        self.assertEqual(oct(self.mc.IMAP_CONFIG.stat().st_mode & 0o777), "0o600")

    def test_netease_login_sends_id(self):
        self.run_cmd(["account", "add", "--json", "--email", "me@163.com"], "AUTHCODE")
        self.assertEqual(self.logins[-1], ("me@163.com", "imap.163.com", True))

    def test_wrong_password_writes_nothing_and_explains(self):
        err = io.StringIO()
        with patch("sys.stderr", err):
            code, data = self.run_cmd(["account", "add", "--json", "--email", "me@gmail.com"], "wrong")
        self.assertEqual(code, 2)
        self.assertIn("应用专用密码", err.getvalue())
        self.assertNotIn("wrong", err.getvalue())
        self.assertEqual(self.secrets, {})
        self.assertFalse(self.mc.IMAP_CONFIG.exists())

    def test_readd_moves_password_to_keychain_and_keeps_other_accounts(self):
        self.mc.IMAP_CONFIG.write_text(json.dumps({"accounts": [
            {"email": "me@gmail.com", "provider": "gmail", "secret": "secret://email/old-ref"},
            {"email": "me@163.com", "provider": "163", "secret": "secret://email/163"}]}))
        code, data = self.run_cmd(["account", "add", "--json", "--email", "me@gmail.com"], "abcdabcdabcdabcd")
        self.assertEqual(code, 0)
        self.assertFalse(data["created"])
        self.assertEqual(self.secrets, {"keychain://wicket/me@gmail.com": "abcdabcdabcdabcd"})
        self.assertEqual([a["secret"] for a in self.config()],
                         ["keychain://wicket/me@gmail.com", "secret://email/163"])

    def test_unknown_domain_needs_provider(self):
        with patch("sys.stderr", io.StringIO()):
            code, _ = self.run_cmd(["account", "add", "--json", "--email", "me@corp.com"], "x")
        self.assertEqual(code, 2)
        self.good["me@corp.com"] = "abcdabcdabcdabcd"
        code, data = self.run_cmd(["account", "add", "--json", "--email", "me@corp.com", "--provider", "gmail"],
                                  "abcdabcdabcdabcd")
        self.assertEqual(code, 0)
        self.assertEqual(self.logins[-1][1], "imap.gmail.com")

    def test_empty_password_and_bad_email(self):
        with patch("sys.stderr", io.StringIO()):
            self.assertEqual(self.run_cmd(["account", "add", "--json", "--email", "me@gmail.com"], "  \n")[0], 2)
            self.assertEqual(self.run_cmd(["account", "add", "--json", "--email", "not-an-email"], "x")[0], 2)

    def test_test_and_remove(self):
        self.run_cmd(["account", "add", "--json", "--email", "me@163.com"], "AUTHCODE")
        self.assertEqual(self.run_cmd(["account", "test", "--json", "--email", "me@163.com"]), (0, {"ok": True}))
        code, data = self.run_cmd(["account", "remove", "--json", "--email", "me@163.com"])
        self.assertEqual(code, 0)
        self.assertEqual(data["secret"], "keychain://wicket/me@163.com")
        self.assertTrue(data["secret_deleted"])
        self.assertEqual(self.config(), [])
        self.assertEqual(self.secrets, {})
        with patch("sys.stderr", io.StringIO()):
            self.assertEqual(self.run_cmd(["account", "test", "--json", "--email", "me@163.com"])[0], 2)


class DiscoverTests(unittest.TestCase):
    def test_lists_mailmaster_addresses_and_marks_bound(self):
        mc = load_module()
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / "data"
            for name in ("a@163.com_7906", "b@gmail.com_1", "a@163.com_2", "not-an-email_3", "cache"):
                (data / name).mkdir(parents=True)
            mc.MAILMASTER_DATA = data
            mc.IMAP_CONFIG = Path(tmp) / "imap.json"
            mc.IMAP_CONFIG.write_text(json.dumps({"accounts": [{"email": "B@gmail.com", "secret": "x"}]}))
            out = io.StringIO()
            with redirect_stdout(out):
                self.assertEqual(mc.main(["account", "discover", "--json"]), 0)
            rows = json.loads(out.getvalue())
        self.assertEqual([(r["email"], r["provider"], r["bound"]) for r in rows],
                         [("a@163.com", "163", False), ("b@gmail.com", "gmail", True)])

    def test_missing_app_returns_empty(self):
        mc = load_module()
        mc.MAILMASTER_DATA = Path("/nonexistent/mailmaster")
        mc.IMAP_CONFIG = Path("/nonexistent/imap.json")
        self.assertEqual(mc.discover_local_accounts(), [])


class KeychainTests(unittest.TestCase):
    def setUp(self):
        self.mc = load_module()

    def test_password_goes_through_stdin_not_argv(self):
        mc = self.mc
        with patch.object(mc.subprocess, "run") as run:
            run.return_value.returncode = 0
            mc.keychain_write("Me@163.com", 'p"w\\x')
        argv = run.call_args.args[0]
        self.assertEqual(argv, ["/usr/bin/security", "-i"])
        cmd = run.call_args.kwargs["input"]
        self.assertIn('-s wicket -a "me@163.com"', cmd)
        self.assertIn('-w "p\\"w\\\\x"', cmd)
        self.assertEqual(run.call_args.kwargs["stdout"], mc.subprocess.DEVNULL)
        self.assertEqual(run.call_args.kwargs["stderr"], mc.subprocess.DEVNULL)
        with self.assertRaises(mc.WicketError):
            mc.keychain_write("me@163.com", "a\nb")

    def test_read_secret_dispatches_by_ref(self):
        mc = self.mc
        with patch.object(mc, "keychain_read", return_value="kc") as kc:
            self.assertEqual(mc.read_secret("keychain://wicket/me@163.com"), "kc")
        kc.assert_called_once_with("me@163.com")
        with patch.object(mc, "kyvault_binary", return_value="/bin/kyvault"), \
                patch.object(mc.subprocess, "run") as run:
            run.return_value.returncode = 0
            run.return_value.stdout = "ky\n"
            self.assertEqual(mc.read_secret("secret://email/x"), "ky")

    def test_migrate_moves_kyvault_ref_to_keychain(self):
        mc = self.mc
        with tempfile.TemporaryDirectory() as tmp:
            mc.IMAP_CONFIG = Path(tmp) / "imap.json"
            mc.IMAP_CONFIG.write_text(json.dumps({"accounts": [
                {"email": "me@163.com", "provider": "163", "secret": "secret://email/163"}]}))
            stored = {}
            with patch.object(mc, "read_secret", side_effect=lambda ref: {"secret://email/163": "AUTH",
                                                                          "keychain://wicket/me@163.com": stored.get("v")}[ref]), \
                    patch.object(mc, "keychain_write", side_effect=lambda a, v: stored.update(v=v)), \
                    patch.object(mc, "verify_login") as verify:
                out = io.StringIO()
                with redirect_stdout(out):
                    self.assertEqual(mc.main(["account", "migrate", "--json", "--email", "me@163.com"]), 0)
            self.assertEqual(stored, {"v": "AUTH"})
            self.assertEqual(verify.call_args.args[1], "AUTH")
            self.assertEqual(json.loads(out.getvalue())["previous"], "secret://email/163")
            self.assertEqual(json.loads(mc.IMAP_CONFIG.read_text())["accounts"][0]["secret"],
                             "keychain://wicket/me@163.com")


if __name__ == "__main__":
    unittest.main()
