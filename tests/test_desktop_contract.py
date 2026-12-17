"""桌面端与命令行的契约：前端调的子命令、桌面端白名单、命令行实际支持的子命令、App 打包的脚本，四处必须对得上。

2026-12-09 通讯录上线后桌面端报「桌面端不允许调用 wicket contacts」：前端和命令行都加了 contacts，
只有 Rust 白名单漏了。浏览器调试走 mock，不经过白名单，所以本地看不出来。这里把几处对齐变成测试，
CI 里就会拦下，不用等到用户点开才发现。
"""
from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LIB_RS = ROOT / "desktop" / "src-tauri" / "src" / "lib.rs"
API_TS = ROOT / "desktop" / "src" / "api.ts"
CLI = ROOT / "scripts" / "wicket"
TAURI_CONF = ROOT / "desktop" / "src-tauri" / "tauri.conf.json"

# 绝不能让桌面端直接调用的子命令：mcp 是给 Agent 的长连接入口，folders 等是只给终端用的。
FORBIDDEN = {"mcp", "migrate", "folders"}


def allowed_subcommands() -> set[str]:
    m = re.search(r"const ALLOWED: &\[&str\] = &\[(.*?)\];", LIB_RS.read_text(), re.S)
    if not m:
        raise AssertionError("lib.rs 里找不到 ALLOWED 白名单，契约测试需要跟着改")
    return set(re.findall(r'"([a-z][a-z-]*)"', m.group(1)))


def frontend_subcommands() -> set[str]:
    # api.ts 里每个交给 run() 的参数数组都以子命令开头，形如 ["contacts", "list", ...]
    # 或 const args = ["send", ...]；以 -- 开头的选项数组不算。
    return set(re.findall(r'\[\s*"([a-z][a-z-]*)"', API_TS.read_text()))


def cli_subcommands() -> set[str]:
    src = CLI.read_text()
    names = set(re.findall(r'sub\.add_parser\("([a-z][a-z-]*)"', src))
    names |= set(re.findall(r'raw\[0\] == "([a-z][a-z-]*)"', src))
    for group in re.findall(r"raw\[0\] in \(([^)]*)\)", src):
        names |= set(re.findall(r'"([a-z][a-z-]*)"', group))
    return names


class DesktopContractTest(unittest.TestCase):
    def test_parsers_find_something(self):
        # 正则失效时下面几条会因为空集合而「假通过」，先把这条路堵上
        self.assertGreaterEqual(len(allowed_subcommands()), 10)
        self.assertGreaterEqual(len(frontend_subcommands()), 10)
        self.assertGreaterEqual(len(cli_subcommands()), 10)

    def test_every_frontend_subcommand_is_allowed_by_desktop(self):
        missing = frontend_subcommands() - allowed_subcommands()
        self.assertFalse(
            missing,
            f"前端会调用 {sorted(missing)}，但 lib.rs 的 ALLOWED 没放行，桌面端会报「不允许调用」",
        )

    def test_every_allowed_subcommand_exists_in_cli(self):
        unknown = allowed_subcommands() - cli_subcommands()
        self.assertFalse(unknown, f"ALLOWED 里的 {sorted(unknown)} 命令行并不支持")

    def test_dangerous_subcommands_stay_blocked(self):
        leaked = allowed_subcommands() & FORBIDDEN
        self.assertFalse(leaked, f"{sorted(leaked)} 不该对桌面端放行")

    def test_every_cli_backed_channel_is_enabled_on_desktop(self):
        """CLI 默认开的通道里，除了会拉起 Mail.app / 读 Chrome 的 mail、web，桌面端都要开，否则 App 里看不到这类账号。"""
        cli = (ROOT / "scripts" / "wicket").read_text(encoding="utf-8")
        m = re.search(r'if not raw:\n\s+return \{([^}]*)\}', cli)
        self.assertIsNotNone(m)
        cli_default = set(re.findall(r'"([a-z]+)"', m.group(1)))
        d = re.search(r'const DESKTOP_CHANNELS: &str = "([^"]+)"', LIB_RS.read_text(encoding="utf-8"))
        self.assertIsNotNone(d)
        desktop = set(d.group(1).split(","))
        self.assertEqual(desktop, cli_default - {"mail", "web"})

    def test_every_dispatched_script_is_bundled_into_app(self):
        # wicket 把 gate/totp/contacts 等转交给同目录的 wicket-xxx；App 里没打包这份就会在用户机器上找不到
        dispatched = set(re.findall(r'parent / "(wicket-[a-z]+)"', CLI.read_text()))
        bundled = {Path(dst).name for dst in json.loads(TAURI_CONF.read_text())["bundle"]["resources"].values()}
        self.assertTrue(dispatched)
        missing = dispatched - bundled
        self.assertFalse(missing, f"{sorted(missing)} 没进 tauri.conf.json 的 resources，App 自带的命令行会缺这一块")

    def test_script_data_files_are_bundled_into_app(self):
        # 脚本按同目录读的数据文件（如发件人名单 sender-rules.json），App 里也要有一份
        scripts = Path(CLI).parent
        data = {f.name for f in scripts.glob("*.json")}
        bundled = {Path(dst).name for dst in json.loads(TAURI_CONF.read_text())["bundle"]["resources"].values()}
        self.assertIn("sender-rules.json", data)
        self.assertFalse(data - bundled, f"{sorted(data - bundled)} 没进 tauri.conf.json 的 resources")


if __name__ == "__main__":
    unittest.main()
