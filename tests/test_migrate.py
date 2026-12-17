import importlib.machinery
import importlib.util
import json
import os
import shlex
import tempfile
import unittest
from pathlib import Path
from unittest import mock

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "wicket-migrate"


def load():
    loader = importlib.machinery.SourceFileLoader("wicket_migrate_test", str(SCRIPT))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


M = load()


class Keychain:
    def __init__(self, items):
        self.items = dict(items)  # (service, account) -> value

    def run(self, cmd, input=None, **kw):
        if cmd[1:] == ["-i"]:
            parts = shlex.split(input)
            self.items[(parts[parts.index("-s") + 1], parts[parts.index("-a") + 1])] = parts[parts.index("-w") + 1]
            return mock.Mock(returncode=0)
        key = (cmd[cmd.index("-s") + 1], cmd[cmd.index("-a") + 1])
        if cmd[1] == "find-generic-password":
            if key in self.items:
                return mock.Mock(returncode=0, stdout=self.items[key] + "\n")
            return mock.Mock(returncode=44, stdout="")
        if cmd[1] == "delete-generic-password":
            self.items.pop(key, None)
            return mock.Mock(returncode=0)
        raise AssertionError(cmd)


class MigrateTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.h = Path(self.tmp.name)
        self.env = mock.patch.dict(os.environ, {"WICKET_MIGRATE_HOME": self.tmp.name,
                                                "WICKET_AGENT_HOME": self.tmp.name,
                                                "WICKET_GATE_DIR": str(self.h / "gate"),
                                                "WICKET_GATE_NOTIFY": "0"})
        self.env.start()
        old = self.h / ".config/mailctl"
        old.mkdir(parents=True)
        (old / "imap.json").write_text(json.dumps({"accounts": [
            {"email": "a@163.com", "secret": "keychain://mailctl/a@163.com"},
            {"email": "b@gmail.com", "secret": "secret://email/x"}]}))
        (old / "totp.json").write_text(json.dumps({"items": [{"id": "t_1", "issuer": "GitHub", "account": "me"}]}))
        (self.h / ".local/bin").mkdir(parents=True)
        (self.h / ".local/bin/wicket").write_text("")
        os.symlink("/nowhere/scripts/mailctl", self.h / ".local/bin/mailctl")
        (self.h / ".cursor").mkdir()
        (self.h / ".cursor/mcp.json").write_text(json.dumps({"mcpServers": {
            "mail": {"command": "/x/.local/bin/mailctl", "args": ["mcp", "--agent", "cursor-work"]},
            "other": {"url": "u"}}}))
        self.kc = Keychain({("mailctl", "a@163.com"): "pw-163", ("mailctl-totp", "t_1"): "JBSWY3DPEHPK3PXP"})
        self.patch = mock.patch.object(M.subprocess, "run", side_effect=self.kc.run)
        self.patch.start()

    def tearDown(self):
        self.patch.stop()
        self.env.stop()
        self.tmp.cleanup()

    def test_full_migration_and_idempotent(self):
        report = M.migrate()
        self.assertEqual(report["problems"], [])
        new = self.h / ".config/wicket"
        self.assertFalse((self.h / ".config/mailctl").exists())
        accounts = json.loads((new / "imap.json").read_text())["accounts"]
        self.assertEqual(accounts[0]["secret"], "keychain://wicket/a@163.com")
        self.assertEqual(accounts[1]["secret"], "secret://email/x")
        self.assertEqual(self.kc.items, {("wicket", "a@163.com"): "pw-163", ("wicket-totp", "t_1"): "JBSWY3DPEHPK3PXP"})
        cursor = json.loads((self.h / ".cursor/mcp.json").read_text())["mcpServers"]
        self.assertEqual(cursor["mail"]["args"], ["mcp", "--agent", "cursor-work"])
        self.assertTrue(cursor["mail"]["command"].endswith(".local/bin/wicket"))
        self.assertEqual(cursor["other"], {"url": "u"})
        self.assertFalse((self.h / ".local/bin/mailctl").is_symlink())
        self.assertEqual(report["agents"][0]["id"], "cursor")

        again = M.migrate()
        self.assertEqual((again["config_dir"], again["accounts"], again["totp"], again["agents"]), (None, [], [], []))
        self.assertFalse(M.needed())

    def test_failed_copy_keeps_old_secret(self):
        real_run = self.kc.run

        def broken(cmd, input=None, **kw):
            if cmd[1:] == ["-i"]:
                return mock.Mock(returncode=1)
            return real_run(cmd, input=input, **kw)

        self.patch.stop()
        with mock.patch.object(M.subprocess, "run", side_effect=broken):
            report = M.migrate()
        self.patch.start()
        self.assertTrue(report["problems"])
        self.assertIn(("mailctl", "a@163.com"), self.kc.items)
        accounts = json.loads((self.h / ".config/wicket/imap.json").read_text())["accounts"]
        self.assertEqual(accounts[0]["secret"], "keychain://mailctl/a@163.com")


if __name__ == "__main__":
    unittest.main()
