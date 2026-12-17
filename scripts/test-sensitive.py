"""Offline hook checks. Only generated fixtures in a temporary repository."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class SensitiveHooks(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        self.env.update(HOME=temp.name, GIT_CONFIG_NOSYSTEM="1", XDG_CONFIG_HOME=temp.name)
        self.call("git", "init", "-q", "-b", "main")
        self.call("git", "config", "user.email", "test@example.org")
        self.call("git", "config", "user.name", "Hook Test")
        (self.root / "scripts").mkdir()
        for path in (".gitleaks.toml", "scripts/check-sensitive.py", "scripts/install-sensitive-hooks.py"):
            shutil.copyfile(ROOT / path, self.root / path)
        self.write("notes.md", "Public information")
        self.call("git", "commit", "-qm", "First commit")
        self.fixture = "Demo" + "42" * 10
        self.sensitive = "imap_" + "password=" + self.fixture
        self.push = self.root / ".git/hooks/pre-push"
        self.push.write_text("#!/bin/sh\ncat > .git/received\n")
        self.push.chmod(0o700)

    def call(self, *args, data="", block=False):
        result = subprocess.run(args, cwd=self.root, env=self.env, input=data, text=True,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        if block:
            self.assertNotEqual(result.returncode, 0)
            self.assertNotIn(self.fixture, result.stdout)
            self.assertIn("阻止" if "敏感" in result.stdout else "禁止提交", result.stdout)
        elif result.returncode:
            self.fail("Unexpected hook failure: " + args[0] + " " + args[1])
        return result.stdout.strip()

    def write(self, name, content):
        (self.root / name).write_text(content + "\n")
        self.call("git", "add", "-f", "--", name)

    def install(self):
        self.call(sys.executable, "-I", "scripts/install-sensitive-hooks.py")

    def test_staged_not_worktree_and_message(self):
        self.install()
        self.install()
        self.write("notes.md", self.sensitive)
        (self.root / "notes.md").write_text("clean\n")
        self.call("git", "commit", "-m", "test", block=True)
        self.write("notes.md", "demo@example.org")
        self.call("git", "commit", "-m", self.sensitive, block=True)
        self.call("git", "commit", "-qm", "Safe example")
        self.write("private.eml", "test")
        self.call("git", "commit", "-m", "mail", block=True)

    def test_outgoing_history_and_prior_hook(self):
        self.install()
        oid = self.call("git", "rev-parse", "HEAD")
        line = f"refs/heads/main {oid} refs/heads/main {'0' * 40}\n"
        cmd = ("git", "hook", "run", "--to-stdin=.git/input", "pre-push", "--", "origin", "test")
        (self.root / ".git/input").write_text(line)
        self.call(*cmd)
        self.assertEqual((self.root / ".git/received").read_text(), line)
        # Build an unpublished side branch from synthetic Git objects.
        self.write("side.txt", self.sensitive)
        tree = self.call("git", "write-tree")
        bad = self.call("git", "commit-tree", tree, "-p", oid, "-m", "temporary fixture")
        clean = self.call("git", "rev-parse", "HEAD^{tree}")
        tip = self.call("git", "commit-tree", clean, "-p", bad, "-m", "remove fixture")
        (self.root / ".git/input").write_text(line + line.replace(oid, tip))
        self.call(*cmd, block=True)

    def test_mail_material(self):
        self.install()
        for value in ["refresh" + "_token=" + self.fixture,
                      "otp" + "auth://totp/demo?secret=" + "ABCDEFGH" * 3,
                      "person" + "73591@" + "gmail.com"]:
            self.write("notes.md", value)
            self.call("git", "commit", "-m", "synthetic", block=True)


if __name__ == "__main__":
    unittest.main()
