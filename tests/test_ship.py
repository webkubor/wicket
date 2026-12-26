"""ship.sh --publish 的流程：在临时假仓库里跑，测试、打包、部署、线上都是假的，不碰真的远端。"""
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FILES = """.gitignore CHANGELOG.md README.md README.en.md llms.txt site/llms.txt site/index.html site/en/index.html site/sitemap.xml
desktop/package.json desktop/src/changelog.json desktop/src-tauri/tauri.conf.json desktop/src-tauri/Cargo.toml
desktop/src-tauri/Cargo.lock desktop/scripts/ship.sh site/scripts/sync-release.mjs site/scripts/release-info.mjs""".split()
ENTRY = {
    "version": "99.0.0", "date": "2099-01-05", "title": "演练", "items": ["条目"], "items_en": ["Item"],
    "site": [{"title": "甲", "text": "A < B"}, {"title": "乙", "text": "$& 说明"}],
    "site_en": [{"title": "A", "text": "one"}, {"title": "B", "text": "two"}],
}


@unittest.skipUnless(shutil.which("node") and shutil.which("git"), "需要 node 和 git")
class ShipTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.repo = self.tmp / "work"
        for name in FILES:
            (self.repo / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(ROOT / name, self.repo / name)
        self.log, self.live, self.broken = self.tmp / "log", self.tmp / "live", self.tmp / "broken"
        self.live.write_text("0.0.1")
        self.stub(self.repo / "desktop/scripts/release.sh",
                  'R2_BASE_URL="https://downloads.invalid"\n'
                  f'echo "release $*" >> "{self.log}"\n'
                  f'if [[ "${{1:-}}" == --publish ]]; then [[ ! -e "{self.broken}" ]] || exit 1; echo 99.0.0 > "{self.live}"; fi\n')
        self.stub(self.repo / "site/scripts/deploy.sh", f'echo "deploy $*" >> "{self.log}"\n')
        (self.repo / "site/scripts/verify-live.mjs").write_text("")
        (self.repo / "scripts").mkdir()
        (self.repo / "scripts/check-sensitive.py").write_text("")
        (self.repo / "tests").mkdir()
        (self.repo / "tests/test_ok.py").write_text("import unittest\nclass T(unittest.TestCase):\n    def test_ok(self): pass\n")
        for name in ("pnpm", "cargo"):
            self.stub(self.tmp / "bin" / name, "")
        self.stub(self.tmp / "bin/curl", f'printf \'{{"version":"%s"}}\' "$(cat "{self.live}")"\n')
        self.env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        self.env.update(PATH=f"{self.tmp / 'bin'}:{os.environ['PATH']}", GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1",
                        GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@example.com",
                        GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@example.com")
        self.git("init", "-q", "-b", "main")
        self.commit("init")
        subprocess.run(["git", "init", "-q", "--bare", str(self.tmp / "origin.git")], check=True, env=self.env)
        self.git("remote", "add", "origin", str(self.tmp / "origin.git"))
        self.git("push", "-q", "origin", "main")
        path = self.repo / "desktop/src/changelog.json"
        path.write_text(json.dumps([ENTRY, *json.loads(path.read_text(encoding="utf-8"))], ensure_ascii=False, indent=2), encoding="utf-8")

    def stub(self, path, body):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("#!/bin/bash\nset -eu\n" + body)
        path.chmod(0o755)

    def git(self, *args):
        return subprocess.run(["git", *args], cwd=self.repo, env=self.env, check=True, capture_output=True, text=True).stdout.strip()

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", message)

    def ship(self, *args):
        return subprocess.run(["/bin/bash", "desktop/scripts/ship.sh", *args], cwd=self.repo, env=self.env, capture_output=True, text=True)

    def remote(self, ref):
        return self.git("ls-remote", "origin", ref).split("\t")[0]

    def test_publish_updates_everything_and_resumes_after_a_failure(self):
        self.broken.touch()
        self.assertNotEqual(self.ship("--publish").returncode, 0)
        self.assertEqual(self.live.read_text(), "0.0.1")
        self.broken.unlink()
        done = self.ship("--publish")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        head = self.git("rev-parse", "HEAD")
        self.assertEqual([self.remote("refs/heads/main"), self.remote("refs/tags/v99.0.0")], [head, head])
        self.assertEqual(self.git("rev-list", "--count", "HEAD"), "2", "重跑不能多提交一次")
        self.assertEqual(self.git("status", "--porcelain"), "")
        self.assertEqual(self.log.read_text().splitlines()[-1].strip(), "deploy")
        text = lambda name: (self.repo / name).read_text(encoding="utf-8")
        for name in ("desktop/package.json", "desktop/src-tauri/tauri.conf.json", "desktop/src-tauri/Cargo.toml",
                     "desktop/src-tauri/Cargo.lock", "README.md", "README.en.md", "llms.txt", "site/llms.txt"):
            self.assertIn("99.0.0", text(name), name)
        self.assertIn("2099 年 1 月 5 日发布", text("site/index.html"))
        self.assertIn("<li><b>甲</b>A &lt; B</li>\n      <li><b>乙</b>$&amp; 说明</li>", text("site/index.html"))
        self.assertIn("Released January 5, 2099", text("site/en/index.html"))
        self.assertIn("## [99.0.0] - 2099-01-05\n", text("CHANGELOG.md"))

        # 之后又有提交、却没写新版本：不能把旧标签挪过去
        self.commit("more")
        again = self.ship("--publish")
        self.assertIn("已经发过了", again.stderr)
        self.assertEqual(self.remote("refs/tags/v99.0.0"), head)

    def test_rehearsal_and_unrelated_changes_publish_nothing(self):
        before = self.remote("refs/heads/main")
        self.assertEqual(self.ship().returncode, 0)
        (self.repo / "stray.txt").write_text("x")
        blocked = self.ship("--publish")
        self.assertNotEqual(blocked.returncode, 0)
        self.assertIn("stray.txt", blocked.stderr)
        self.assertEqual(self.remote("refs/heads/main"), before)
        self.assertEqual(self.remote("refs/tags/v99.0.0"), "")
        self.assertNotIn("--publish", self.log.read_text())


if __name__ == "__main__":
    unittest.main()
