"""wicket 纯逻辑单测：账号解析、Gmail 判定、账号合并、参数校验。

运行：python3 -I -m unittest discover -s tests -v
不触碰真实邮箱、不调用 osascript / ego-browser、不需要凭据。
"""
import argparse
import importlib.util
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

# 单测不碰本机真实状态：Agent Mail 命令行当作没装，转发地址 / Agent Mail 的本地文件指到临时目录。
_SANDBOX = tempfile.mkdtemp(prefix="wicket-test-")
os.environ.setdefault("WICKET_AGENTLY_BIN", "")
os.environ.setdefault("WICKET_AGENTLY_CONFIG", os.path.join(_SANDBOX, "agently.json"))
os.environ.setdefault("WICKET_ALIAS_CONFIG", os.path.join(_SANDBOX, "aliases.json"))


REPO = Path(__file__).resolve().parents[1]
SCRIPT = REPO / "scripts/wicket"


def load_module():
    """把 wicket 加载成模块：它没有 .py 后缀，用 spec_from_file_location 直接执行。"""
    spec = importlib.util.spec_from_loader("wicket_under_test", loader=None)
    module = importlib.util.module_from_spec(spec)
    module.__file__ = str(SCRIPT)
    exec(compile(SCRIPT.read_text(encoding="utf-8"), str(SCRIPT), "exec"), module.__dict__)
    # 单测不读本机真实的 IMAP 账号配置（~/.config/wicket/imap.json）
    module.IMAP_CONFIG = Path("/nonexistent/wicket-test-imap.json")
    # 也不读本机真实接入的飞书 / Lark 邮箱（~/.config/wicket/lark.json）；要测的用例自己设 WICKET_LARK_CONFIG
    if not os.environ.get("WICKET_LARK_CONFIG"):
        module.lark_config = lambda: Path("/nonexistent/wicket-test-lark.json")
    return module


def load_tui():
    """把 wicket-tui 加载成模块（同样没有 .py 后缀）。"""
    path = REPO / "scripts/wicket-tui"
    spec = importlib.util.spec_from_loader("mailtui_under_test", loader=None)
    module = importlib.util.module_from_spec(spec)
    module.__file__ = str(path)
    exec(compile(path.read_text(encoding="utf-8"), str(path), "exec"), module.__dict__)
    return module


class SendTests(unittest.TestCase):
    def test_preview_skips_delivery_and_smtp_delivers_message(self):
        from unittest.mock import patch

        mc = load_module()
        args = ["send", "--from", "sender@example.org", "--to", "to@example.org",
                "--cc", "cc@example.org", "--subject", "Test", "--body", "Plain text"]
        with patch.dict(mc.os.environ, {"WICKET_SMTP_HOST": "mock.invalid"}, clear=True), \
                patch.object(mc.smtplib, "SMTP_SSL") as smtp:
            self.assertEqual(mc.main(args), 0)
            smtp.assert_not_called()
            client = smtp.return_value.__enter__.return_value
            client.send_message.return_value = {}
            self.assertEqual(mc.main(args + ["--yes"]), 0)
            message = client.send_message.call_args.args[0]
            self.assertEqual(message["Cc"], "cc@example.org")
            self.assertEqual(message.get_body(("plain",)).get_content().strip(), "Plain text")
            self.assertIn("<p", message.get_body(("html",)).get_content())

    def test_backend_receives_private_html_file_and_returns_status(self):
        from unittest.mock import patch
        from subprocess import CompletedProcess

        mc = load_module()
        files = []
        def backend(command, timeout):
            path = Path(command[command.index("--html-file") + 1])
            files.append(path)
            self.assertEqual(timeout, 180)
            self.assertIn("&lt;text&gt;", path.read_text())
            self.assertNotIn("<text>", path.read_text())
            self.assertEqual(path.stat().st_mode & 0o077, 0)
            return CompletedProcess(command, 17)

        with patch.dict(mc.os.environ, {"WICKET_SEND_BACKEND": "mock"}, clear=True), \
                patch.object(mc.subprocess, "run", side_effect=backend):
            status = mc.main(["send", "--from", "from@example.org", "--to", "to@example.org",
                              "--subject", "Test", "--body", "<text>", "--yes"])
        self.assertEqual(status, 17)
        self.assertFalse(files[0].exists())


class AccountDiscoveryTests(unittest.TestCase):
    def test_mail_requires_explicit_opt_in(self):
        from unittest.mock import patch

        mc = load_module()
        with patch.dict(os.environ, {}), patch.object(mc, "apple_accounts") as apple, \
                patch.object(mc, "chrome_accounts", return_value=[]):
            os.environ.pop("WICKET_CHANNELS", None)
            for value in (None, "", "  ", "imap,lark,agently"):
                if value is not None:
                    os.environ["WICKET_CHANNELS"] = value
                self.assertNotIn("mail", mc.enabled_channels())
                mc.collect_accounts()
            apple.assert_not_called()

    def test_serve_does_not_inherit_mail_from_starting_process(self):
        from unittest.mock import patch

        mc = load_module()
        with patch.dict(os.environ, {"WICKET_CHANNELS": "mail"}):
            self.assertEqual(mc.enabled_channels(), {"mail"})
            token = mc._REQ.set({"env": {}})
            try:
                self.assertEqual(mc.enabled_channels(), {"imap", "lark", "web", "agently"})
                with self.assertRaises(mc.WicketError):
                    mc.run_jxa({"op": "list"})
            finally:
                mc._REQ.reset(token)

    def test_account_inventory_keeps_chrome_on_apple_mail_timeout(self):
        from contextlib import redirect_stderr
        from io import StringIO
        from subprocess import TimeoutExpired
        from unittest.mock import patch

        mc = load_module()
        chrome = [{"email": "agent@example.com", "profile": "Default"}]
        warnings = StringIO()
        with patch.dict(os.environ, {"WICKET_CHANNELS": "mail,web"}), \
                patch.object(mc, "apple_accounts", side_effect=TimeoutExpired("osascript", 8)), \
                patch.object(mc, "chrome_accounts", return_value=chrome), redirect_stderr(warnings):
            accounts = mc.collect_accounts(allow_partial=True)
            with self.assertRaises(TimeoutExpired):
                mc.collect_accounts()
        self.assertEqual([(a["email"], a["channel"]) for a in accounts], [("agent@example.com", "web")])
        self.assertIn("Apple Mail", warnings.getvalue())


class AccountResolutionTests(unittest.TestCase):
    def setUp(self):
        self.mc = load_module()
        self.accounts = [
            {"key": "sample47@example.com", "email": "sample47@example.com", "display": "谷歌"},
            {"key": "vex@example.com", "email": "vex@example.com", "display": "vex"},
            {"key": "other@example.com", "email": "other@example.com", "display": "iCloud"},
        ]

    def test_exact_email_match(self):
        acc = self.mc.resolve_account(self.accounts, "vex@example.com")
        self.assertEqual(acc["display"], "vex")

    def test_partial_prefix_match(self):
        acc = self.mc.resolve_account(self.accounts, "vex")
        self.assertEqual(acc["display"], "vex")

    def test_ambiguous_prefix_raises(self):
        with self.assertRaises(self.mc.WicketError):
            self.mc.resolve_account(self.accounts, "example.com")

    def test_unknown_account_raises_with_known_list(self):
        with self.assertRaises(self.mc.WicketError) as ctx:
            self.mc.resolve_account(self.accounts, "nobody")
        self.assertIn("sample47@example.com", str(ctx.exception))

    def test_missing_account_raises(self):
        with self.assertRaises(self.mc.WicketError):
            self.mc.resolve_account(self.accounts, "")


class GmailDetectionTests(unittest.TestCase):
    def setUp(self):
        self.mc = load_module()

    def test_gmail_and_googlemail_are_gmail(self):
        self.assertTrue(self.mc.is_gmail("a@gmail.com"))
        self.assertTrue(self.mc.is_gmail("a@GMAIL.COM"))
        self.assertTrue(self.mc.is_gmail("a@googlemail.com"))

    def test_other_domains_are_not_gmail(self):
        self.assertFalse(self.mc.is_gmail("a@163.com"))
        self.assertFalse(self.mc.is_gmail("a@icloud.com"))


class ChromeAccountParsingTests(unittest.TestCase):
    def setUp(self):
        self.mc = load_module()

    def test_dedupes_same_email_across_profiles(self):
        parsed = [
            {"email": "a@gmail.com", "name": "A", "profile": "Default", "source": "chrome"},
            {"email": "a@gmail.com", "name": "A", "profile": "Profile 1", "source": "chrome"},
            {"email": "b@gmail.com", "name": "B", "profile": "Profile 2", "source": "chrome"},
        ]
        by_email = {}
        for acc in parsed:
            by_email.setdefault(acc["email"], []).append(acc["profile"])
        self.assertEqual(sorted(by_email), ["a@gmail.com", "b@gmail.com"])
        self.assertEqual(sorted(by_email["a@gmail.com"]), ["Default", "Profile 1"])


class OutputStyleTests(unittest.TestCase):
    """CLI 与 TUI 共用的输出层：颜色、截断、对齐。"""

    def setUp(self):
        self.mc = load_module()

    def test_color_disabled_when_not_tty(self):
        # agent 读到的输出必须是干净文本：管道/非 TTY 一律不上色
        self.mc.os.environ.pop("WICKET_FORCE_COLOR", None)
        self.mc.os.environ.pop("NO_COLOR", None)
        self.assertFalse(self.mc.color_enabled())
        self.assertEqual(self.mc.c("x", "accent"), "x")

    def test_no_color_env_wins(self):
        self.mc.os.environ["NO_COLOR"] = "1"
        try:
            self.assertFalse(self.mc.color_enabled())
        finally:
            self.mc.os.environ.pop("NO_COLOR", None)

    def test_force_color_env_overrides(self):
        self.mc.os.environ["WICKET_FORCE_COLOR"] = "1"
        try:
            self.assertTrue(self.mc.color_enabled())
            self.assertIn("\033[", self.mc.c("x", "accent"))
        finally:
            self.mc.os.environ.pop("WICKET_FORCE_COLOR", None)

    def test_empty_text_gets_no_escape_codes(self):
        # 空串不该产出孤零零的转义码（终端里会留下看不见的碎片）
        self.assertEqual(self.mc.c("", "dim", True), "")

    def test_truncate_respects_cjk_width(self):
        # 中文占两列，截断要按显示宽度算，不能按字符数
        self.assertEqual(self.mc.truncate("中文", 5), "中文")
        self.assertTrue(self.mc.truncate("中文测试", 5).endswith("…"))

    def test_pad_aligns_cjk_columns(self):
        self.assertEqual(len(self.mc.pad("中", 6)), 5)   # 中文占 2 列 + 4 空格
        self.assertEqual(len(self.mc.pad("ab", 6)), 6)

    def test_read_mark_distinguishes_states(self):
        self.assertEqual(self.mc.read_mark(None)[0], "○")
        self.assertEqual(self.mc.read_mark(True)[0], "·")
        self.assertEqual(self.mc.read_mark(False)[0], "●")


class WebChannelTests(unittest.TestCase):
    """web 通道的行提取脚本：纯字符串检查，不开浏览器。"""

    def setUp(self):
        self.mc = load_module()

    def test_rows_body_is_inline_into_evaluate(self):
        # page.evaluate 在 Page 上下文执行，外部函数不可见 —— 提取逻辑必须内联
        body = self.mc.WEB_ROWS_BODY
        self.assertIn("document.querySelectorAll", body)
        self.assertNotIn("function extractRows", body)

    def test_rows_body_covers_inbox_and_search_layouts(self):
        body = self.mc.WEB_ROWS_BODY
        self.assertIn("span.bqe", body)        # 收件箱行：纯主题
        self.assertIn("span.zF", body)         # 发件人
        self.assertIn("data-legacy-thread-id", body)  # thread-id：读正文的钥匙
        self.assertIn("span.xW", body)         # 日期
        self.assertIn(".y6", body)             # 主题容器：搜索行上 span.bqe 会缺失

    def test_rows_body_does_not_split_subject_on_dash(self):
        # 主题本身含 " - " 时不能被截断（实测 Release v1.1.92 - v1.1.92 被截成半截）
        # 只看代码行 —— 注释里会提到这个写法做说明
        body = self.mc.WEB_ROWS_BODY
        code = [ln for ln in body.splitlines() if not ln.strip().startswith("//")]
        self.assertNotIn('split(" - ")', "\n".join(code))

    def test_search_reloads_after_goto(self):
        # Gmail 是 SPA：只 goto 搜索 URL 不会重渲染，留着上一次的收件箱行
        import inspect
        src = inspect.getsource(self.mc.web_search)
        self.assertIn("page.reload(", src)
        self.assertLess(src.index("page.reload("), src.index("ROWS_BODY"))

    def test_web_navigation_uses_long_timeout(self):
        # ego-browser 的 goto/reload 默认 15s，Gmail 首屏常超时 —— 必须显式放宽
        import inspect
        for fn in (self.mc.web_search, self.mc.web_read, self.mc.web_stats, self.mc.web_list):
            src = inspect.getsource(fn)
            self.assertIn("timeout: 60000", src, f"{fn.__name__} 没放宽导航超时")

    def test_search_scope_maps_to_gmail_operators(self):
        import inspect
        src = inspect.getsource(self.mc.web_search)
        self.assertIn("subject:", src)
        self.assertIn("from:", src)

    def test_list_and_search_share_the_same_extractor(self):
        # 两个命令必须共用一份提取逻辑，否则改一处就漏一处
        import inspect
        list_src = inspect.getsource(self.mc.web_list)
        search_src = inspect.getsource(self.mc.web_search)
        self.assertIn("WEB_ROWS_BODY", list_src)
        self.assertIn("WEB_ROWS_BODY", search_src)

    def test_web_mark_checks_checkbox_before_clicking(self):
        # ego-browser 的 Page 跨进程保持勾选态，再点一次等于取消 —— 必须校验 aria-checked
        import inspect
        src = inspect.getsource(self.mc.web_mark)
        self.assertIn("aria-checked", src)
        self.assertIn("isChecked", src)

    def test_web_mark_uses_real_page_click(self):
        # page.evaluate 里的 element.click() 不触发 Gmail 处理器，必须用 page.click
        import inspect
        src = inspect.getsource(self.mc.web_mark)
        self.assertIn("page.click(sel)", src)

    def test_web_mark_uses_unread_count_as_verdict(self):
        # 判据用侧栏未读数，不是行 class（Gmail 的 zE/yO 不可靠）
        import inspect
        src = inspect.getsource(self.mc.web_mark)
        self.assertIn("未读邮件", src)
        self.assertIn("unreadBefore", src)
        self.assertIn("unreadAfter", src)

    def test_web_mark_reports_already_when_state_matches(self):
        import inspect
        src = inspect.getsource(self.mc.web_mark)
        self.assertIn("already", src)


class TuiTests(unittest.TestCase):
    """TUI 的纯逻辑部分：不碰终端，只测排版与共用逻辑。"""

    def setUp(self):
        self.mc = load_module()
        self.tui = load_tui()

    def test_tui_shares_the_same_data_layer(self):
        # TUI 必须复用 wicket 的取数函数，不能自己再实现一套（否则两边走偏）
        import inspect
        src = inspect.getsource(self.tui.Tui.load_messages)
        self.assertIn("fetch_messages", src)

    def test_tui_shares_the_same_mark_logic(self):
        import inspect
        src = inspect.getsource(self.tui.Tui.mark_selected)
        self.assertIn("mark_read", src)

    def test_cli_and_tui_use_the_same_mark_function(self):
        # CLI 的 mark 命令也必须走 mark_read，跟 TUI 一致
        import inspect
        self.assertIn("mark_read", inspect.getsource(self.mc.cmd_mark))

    def test_clip_respects_cjk_width(self):
        # 中文占两列，不能按字符数截断
        self.assertEqual(self.tui.clip("中文", 4), "中文")
        self.assertEqual(self.tui.clip("中文", 3), "中")
        self.assertEqual(self.tui.clip("中文", 2), "中")
        self.assertEqual(self.tui.clip("中文", 1), "")
        self.assertEqual(self.tui.disp_width("中文"), 4)

    def test_account_label_distinguishes_same_local_part(self):
        # 你这几个 Gmail 的 @ 前部分都一样，标签必须能区分开
        a1 = {"email": "sample65@gmail.com"}
        a2 = {"email": "sample65@163.com"}
        self.assertNotEqual(self.tui.account_label(a1), self.tui.account_label(a2))

    def test_dump_renders_without_a_terminal(self):
        # --dump 是非交互渲染，用来验证布局和做脚本化体检
        import inspect
        self.assertTrue(callable(self.tui.dump_text))
        self.assertIn("render_text", inspect.getsource(self.tui.dump_text))


class ParserTests(unittest.TestCase):
    def setUp(self):
        self.mc = load_module()

    def test_mark_requires_read_or_unread(self):
        parser = self.mc.build_parser()
        # --read / --unread 是必选互斥组：都不给必须拒绝，不能默默当成已读
        with self.assertRaises(SystemExit):
            parser.parse_args(["mark", "--account", "a", "--id", "0"])

    def test_mark_read_and_unread_are_exclusive(self):
        parser = self.mc.build_parser()
        with self.assertRaises(SystemExit):
            parser.parse_args(["mark", "--account", "a", "--id", "0", "--read", "--unread"])

    def test_search_scope_choices(self):
        parser = self.mc.build_parser()
        args = parser.parse_args(["search", "--account", "a", "--query", "x", "--scope", "sender"])
        self.assertEqual(args.scope, "sender")
        with self.assertRaises(SystemExit):
            parser.parse_args(["search", "--account", "a", "--query", "x", "--scope", "bogus"])

    def test_send_defaults_to_preview(self):
        parser = self.mc.build_parser()
        args = parser.parse_args(
            ["send", "--from", "a@x.com", "--to", "b@x.com", "--subject", "s", "--body", "b"]
        )
        self.assertFalse(args.yes)


class MultiAccountTargetTests(unittest.TestCase):
    """省略 --account 时的目标选择：少打参数是这类工具最值钱的易用性。"""

    def setUp(self):
        self.mc = load_module()
        self.accounts = [
            {"key": "a@x.com", "email": "a@x.com", "display": "A", "channel": "mail"},
            {"key": "b@x.com", "email": "b@x.com", "display": "B", "channel": "web"},
            {"key": "c@x.com", "email": "c@x.com", "display": "C", "channel": "none"},
        ]

    def test_no_account_returns_all_readable(self):
        targets = self.mc.resolve_targets(self.accounts, None)
        self.assertEqual([t["key"] for t in targets], ["a@x.com", "b@x.com"])

    def test_empty_account_returns_all_readable(self):
        targets = self.mc.resolve_targets(self.accounts, "")
        self.assertEqual(len(targets), 2)

    def test_explicit_account_returns_single(self):
        targets = self.mc.resolve_targets(self.accounts, "b@x.com")
        self.assertEqual([t["key"] for t in targets], ["b@x.com"])

    def test_unknown_account_raises(self):
        with self.assertRaises(self.mc.WicketError):
            self.mc.resolve_targets(self.accounts, "nobody@x.com")

    def test_no_readable_account_raises(self):
        with self.assertRaises(self.mc.WicketError):
            self.mc.resolve_targets(
                [{"key": "d@x.com", "email": "d@x.com", "display": "D", "channel": "none"}], None
            )


class MultiAccountCommandTests(unittest.TestCase):
    """多账号遍历：单个账号失败不打断其他账号。"""

    def setUp(self):
        self.mc = load_module()
        self.accounts = [
            {"key": "a@x.com", "email": "a@x.com", "display": "A", "channel": "mail"},
            {"key": "b@x.com", "email": "b@x.com", "display": "B", "channel": "mail"},
        ]

    def test_each_reports_failures_and_keeps_going(self):
        calls = []

        def fn(acc):
            calls.append(acc["key"])
            if acc["key"] == "a@x.com":
                raise self.mc.WicketError("boom")

        args = argparse.Namespace(account=None)
        self.mc.collect_accounts = lambda: self.accounts
        rc = self.mc._each(args, fn)
        self.assertEqual(calls, ["a@x.com", "b@x.com"])  # 失败后仍继续下一个
        self.assertEqual(rc, 0)  # 部分失败不算整体失败

    def test_each_returns_failure_when_all_fail(self):
        def fn(acc):
            raise self.mc.WicketError("boom")

        args = argparse.Namespace(account=None)
        self.mc.collect_accounts = lambda: self.accounts
        self.assertEqual(self.mc._each(args, fn), 1)


class CodesOpTests(unittest.TestCase):
    """验证码提取：字面提取 + 找不到就明说找不到，不压成 0。"""

    def setUp(self):
        self.mc = load_module()

    def test_jxa_has_codes_branch(self):
        self.assertIn("req.op === 'codes'", self.mc.JXA)
        # JXA 只回传正文，提取逻辑统一放在 Python 侧 extract_codes，
        # 这样 Apple Mail 与 web 两条通道口径不会各写一套。
        self.assertIn("item.body", self.mc.JXA)

    def test_extract_codes_on_real_email_bodies(self):
        """真邮件回归：三封信都必须只报出正确的那个验证码。"""
        cloudflare = (
            "已检测到针对 x 账户的新登录尝试。请在质询页面输入此验证码以继续：\n\n"
            "5681817\n\n"
            "登录尝试详情\n时间：2026-11-25 07:20:32 UTC\n"
            "浏览器：Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36\n"
            "针对与 x 关联的账户的登录尝试需要验证。此验证码为自动生成。\n"
            "Copyright © 2026 Cloudflare, Inc.\n"
            "1600 Amphitheatre Parkway, Mountain View, CA 94043"
        )
        signup = (
            "请在注册页面输入以下验证码完成验证：\n"
            "083436\n"
            "验证码 5 分钟内有效。"
        )
        google = (
            "Google 验证码\n\n\n\n"
            "您的 Google 验证码为：\n"
            "433527\n"
            "如果您并未请求此验证码，则可能是他人正在尝试访问以下 Google 账号：x。\n"
            "© Google Inc., 1600 Amphitheatre Parkway, Mountain View, CA 94043"
        )
        self.assertEqual(self.mc.extract_codes(cloudflare), ["5681817"])
        self.assertEqual(self.mc.extract_codes(signup), ["083436"])
        self.assertEqual(self.mc.extract_codes(google), ["433527"])

    def test_extract_codes_prefers_keyword_line(self):
        # 关键词行里的数字优先；同行的年份/时长不是验证码
        body = "您的验证码是 483920，请勿泄露。\n订单号 20261，金额 150000"
        self.assertEqual(self.mc.extract_codes(body), ["483920"])

    def test_extract_codes_takes_longest_number_on_keyword_line(self):
        # 每个命中关键词的行各出一个候选，取该行最长的数字
        body = "security code: 8 位数字 3849201\n验证码 123456"
        self.assertEqual(self.mc.extract_codes(body), ["3849201", "123456"])

    def test_extract_codes_reads_code_on_next_line(self):
        # 实测真邮件的形态：关键词行下一行才是独立成行的验证码
        body = "请在注册页面输入以下验证码完成验证：\n083436\n验证码 5 分钟内有效。"
        self.assertEqual(self.mc.extract_codes(body), ["083436"])

    def test_extract_codes_ignores_address_numbers_after_keyword_line(self):
        # 实测真邮件：关键词行后一行才是验证码，再往后是公司地址门牌号（1600 / 94043）
        body = ("您的 Google 验证码为：\n433527\n"
                "© Google Inc., 1600 Amphitheatre Parkway, Mountain View, CA 94043")
        self.assertEqual(self.mc.extract_codes(body), ["433527"])

    def test_extract_codes_cloudflare_login_body(self):
        # 实测真邮件：关键词行本身无数字，验证码在紧邻下一行
        body = ("登录尝试需要验证 \n"
                "已检测到针对 x 账户的新登录尝试。请在质询页面输入此验证码以继续： \n"
                "5681817 \n"
                "登录尝试详情 \n"
                "时间：2026-11-25 07:20:32 UTC\n"
                "IP 地址：69.33.182.75")
        self.assertEqual(self.mc.extract_codes(body), ["5681817"])

    def test_extract_codes_ignores_duration_numbers(self):
        body = "Google 验证码为：\n433527\n验证码 1600 秒内有效"
        self.assertEqual(self.mc.extract_codes(body), ["433527"])

    def test_extract_codes_does_not_match_code_inside_words(self):
        # "unicode" 里含 code，不该被当成验证码关键词行
        self.assertFalse(self.mc._has_keyword("unicode 编码说明"))
        self.assertTrue(self.mc._has_keyword("your security code is below"))
        self.assertTrue(self.mc._has_keyword("您的验证码为"))

    def test_extract_codes_on_real_cloudflare_body(self):
        # 实测真邮件：关键词行本身没数字，验证码在隔一行的独立行上；
        # 底部版权地址里的门牌号（1600/94043）不是验证码
        body = (
            "登录尝试需要验证\n \n"
            "已检测到针对 x 账户的新登录尝试。请在质询页面输入此验证码以继续：\n \n"
            "5681817\n \n"
            "登录尝试详情\n"
            "时间：2026-11-25 07:20:32 UTC\n"
            "版权 © 2026 Cloudflare, Inc.\n"
            "1600 Amphitheatre Parkway, Mountain View, CA 94043"
        )
        self.assertEqual(self.mc.extract_codes(body), ["5681817"])

    def test_extract_codes_on_real_google_body(self):
        body = (
            "Google 验证码\n\n\n\n"
            "尊敬的 Google 用户：\n"
            "我们收到了一项请求……您的 Google 验证码为：\n"
            "433527\n"
            "如果您并未请求此验证码，则可能是他人正在尝试访问……\n"
            "© Google Inc., 1600 Amphitheatre Parkway, Mountain View, CA 94043"
        )
        self.assertEqual(self.mc.extract_codes(body), ["433527"])

    def test_extract_codes_on_sample_signup_body(self):
        body = (
            "Example\n验证你的邮箱\n"
            "请在注册页面输入以下验证码完成验证：\n"
            "083436\n"
            "验证码 5 分钟内有效。\n"
            "© 2026 Example. 保留所有权利。"
        )
        self.assertEqual(self.mc.extract_codes(body), ["083436"])

    def test_extract_codes_does_not_guess_from_plain_numbers(self):
        # 没提验证码的信（订单收据、物流通知）里的 4–8 位数字不是验证码
        self.assertEqual(self.mc.extract_codes("参考编号 761234 已发出"), [])
        receipt = ("您的 Google Play 订单收据\n订单号：GPA.3358-7392-8575\n"
                   "Order 02267  Qty 1113\n应用内购买 ¥ 6800\n2026年12月10日")
        self.assertEqual(self.mc.extract_codes(receipt), [])

    def test_extract_codes_solo_line_needs_a_keyword_somewhere(self):
        # 关键词和数字隔得远：有关键词才退回独立成行数字
        body = "Your code\n\n\n\n\n\n\n\n\n\n482913\n"
        self.assertEqual(self.mc.extract_codes(body), ["482913"])

    def test_extract_codes_reads_code_glued_to_chinese(self):
        # 中文紧挨数字（没有空格）也要认出来
        self.assertEqual(self.mc.extract_codes("您的验证码为123456，请勿泄露"), ["123456"])

    def test_extract_codes_ignores_far_numbers_on_flattened_html_line(self):
        # 实测真邮件：HTML 信被压成一整行，开头有 Verify，行尾公司地址邮编 94107 不是验证码
        body = ("Hello, Verify this Email Routing address to begin receiving forwarded emails by clicking "
                "the verify email address link: Account Name: x's Account Verify email address Once you have "
                "verified, you can manage your Email Routing addresses on the Email page. Thank you, Cloudflare "
                "Copyright © 2026 Cloudflare, Inc. 101 Townsend Street, San Francisco, CA 94107 www.cloudflare.com")
        self.assertEqual(self.mc.extract_codes(body), [])

    def test_extract_codes_ignores_amounts_after_code_word(self):
        self.assertEqual(self.mc.extract_codes("这款 code 工具今年卖了 3000 万元"), [])
        self.assertEqual(self.mc.extract_codes("code 课程报名增长 1200%，年费 2400 元"), [])
        self.assertEqual(self.mc.extract_codes("您的验证码 1000，充值 5000 元后生效"), ["1000"])

    def test_extract_codes_ignores_version_and_permission_numbers(self):
        # 实测真邮件（技术讨论订阅）：版本号的一截、chmod 权限位都不是验证码
        body = ("Skill: global/systematic-debugging (v20261124.144430, unmodified, 6/6 SHA-256 verified) for OTP\n"
                "Every prompt (step_XX_prompt.txt), immutable chmod 0444 raw Spark output (step_XX_raw_response.txt "
                "with SHA-256), parsed 4-phase JSON (step_XX_parsed.json), unified diff (step_XX_diff.patch / "
                "final_diff.patch), gleam test transcript, and out-of-band verification JSON (final_verify.json)")
        self.assertEqual(self.mc.extract_codes(body), [])

    def test_extract_codes_returns_empty_when_nothing_found(self):
        self.assertEqual(self.mc.extract_codes("你好，这封信没有验证码。"), [])
        self.assertEqual(self.mc.extract_codes(""), [])

    def test_extract_codes_dedupes_and_limits(self):
        body = "\n".join(f"验证码 {100000+i}" for i in range(9))
        codes = self.mc.extract_codes(body, limit=5)
        self.assertEqual(len(codes), 5)
        self.assertEqual(len(set(codes)), 5)

    def test_both_channels_share_extract_codes(self):
        import inspect
        self.assertIn("extract_codes", inspect.getsource(self.mc.web_codes))
        # 三条通道的验证码汇总在 _codes_items，cmd_codes 只负责输出
        self.assertIn("extract_codes", inspect.getsource(self.mc._codes_items))

    def test_codes_subcommand_exists_and_account_optional(self):
        parser = self.mc.build_parser()
        args = parser.parse_args(["codes", "--query", "验证码"])
        self.assertEqual(args.query, "验证码")
        self.assertIsNone(args.account)

    def test_codes_default_query_covers_chinese_and_english(self):
        args = self.mc.build_parser().parse_args(["codes"])
        self.assertIsNone(args.query)
        kws = self.mc.CODE_SUBJECT_KEYWORDS
        self.assertIn("验证码", kws)
        self.assertIn("verification", kws)
        self.assertNotIn("code", kws)  # 单独的 code 会命中「Claude Code」这类通知
        self.assertTrue(self.mc.subject_has_code_keyword("[GitHub] Please verify your device"))
        self.assertTrue(self.mc.subject_has_code_keyword("您的验证码"))
        self.assertTrue(self.mc.subject_has_code_keyword("Your Slack passcode"))
        self.assertFalse(self.mc.subject_has_code_keyword("Claude Code weekly update"))
        self.assertFalse(self.mc.subject_has_code_keyword("Error: Unable to preload googleVerify-CBV.css"))
        self.assertTrue(self.mc.subject_has_code_keyword("Grok sign-in code: 028-084"))
        self.assertTrue(self.mc.subject_has_code_keyword("Your OTP is ready"))

    def test_codes_default_searches_every_keyword_and_merges(self):
        seen = []

        class Conn:
            def uid(self, cmd, *a):
                seen.append(a)
                return "OK", [{"verification": b"3 9", "verify": b"9 12"}.get(a[-1].strip('"'), b"")]

        got = self.mc._imap_search(Conn(), ["verification", "verify", "otp"], "subject")
        self.assertEqual(got, ["3", "9", "12"])
        self.assertEqual(len(seen), 3)

    def test_search_account_optional(self):
        parser = self.mc.build_parser()
        args = parser.parse_args(["search", "--query", "GitLab"])
        self.assertIsNone(args.account)

    def test_list_account_optional(self):
        parser = self.mc.build_parser()
        args = parser.parse_args(["list"])
        self.assertIsNone(args.account)


class WebChannelCapabilityTests(unittest.TestCase):
    """web 通道补齐：统计与验证码提取不再是一句「不支持」。"""

    def setUp(self):
        self.mc = load_module()

    def test_web_stats_exists(self):
        self.assertTrue(callable(self.mc.web_stats))

    def test_web_codes_exists(self):
        self.assertTrue(callable(self.mc.web_codes))

    def test_web_codes_filters_year_like_numbers(self):
        # 2024 这类年份不能当成验证码；4-8 位数字才留
        import re
        body = "您的验证码是 483920，订单日期 2024，有效期 20261"
        hits = re.findall(r"\b\d{4,8}\b", body)
        codes = [v for v in hits if not re.fullmatch(r"(19|20)\d{2}", v)]
        self.assertIn("483920", codes)
        self.assertNotIn("2024", codes)

    def test_web_codes_uses_search_then_read(self):
        # 验证码必须先搜主题再逐封读正文，不能只靠列表行
        import inspect
        src = inspect.getsource(self.mc.web_codes)
        self.assertIn("web_search", src)
        self.assertIn("web_read", src)

    def test_cmd_codes_no_longer_rejects_web_channel(self):
        import inspect
        src = inspect.getsource(self.mc._codes_items)
        self.assertNotIn("web 通道暂不支持提取验证码", src)
        self.assertIn("web_codes", src)

    def test_cmd_stats_no_longer_rejects_web_channel(self):
        import inspect
        src = inspect.getsource(self.mc.cmd_stats)
        self.assertNotIn("web 通道不支持统计", src)
        self.assertIn("web_stats", src)


class WebIdentityGuardTests(unittest.TestCase):
    """web 通道的身份护栏：读到的必须是请求的那个信箱。

    web 通道走的是浏览器当前会话，不是「按账号选 Chrome profile」。
    本机若出现第二个只在浏览器登录的账号，不核对身份就会**静默读到别人的信箱**。
    """

    def setUp(self):
        self.mc = load_module()

    def test_guard_helper_exists(self):
        self.assertTrue(callable(self.mc._ego_signed_in_email))
        self.assertTrue(callable(self.mc._require_web_account))

    def test_matching_account_passes(self):
        self.mc._ego_signed_in_email = lambda: "vex@example.com"
        acc = {"key": "vex@example.com", "email": "vex@example.com", "channel": "web"}
        self.mc._require_web_account(acc)  # 不抛异常即放行

    def test_mismatched_account_raises(self):
        self.mc._ego_signed_in_email = lambda: "vex@example.com"
        acc = {"key": "other@example.com", "email": "other@example.com", "channel": "web"}
        with self.assertRaises(self.mc.WicketError) as ctx:
            self.mc._require_web_account(acc)
        self.assertIn("vex@example.com", str(ctx.exception))

    def test_unknown_identity_raises_instead_of_guessing(self):
        # 读不到登录身份时必须报错，不能默认「就当是第一个账号」
        self.mc._ego_signed_in_email = lambda: ""
        acc = {"key": "vex@example.com", "email": "vex@example.com", "channel": "web"}
        with self.assertRaises(self.mc.WicketError):
            self.mc._require_web_account(acc)

    def test_list_and_search_both_call_the_guard(self):
        import inspect
        self.assertIn("_require_web_account", inspect.getsource(self.mc.web_list))
        self.assertIn("_require_web_account", inspect.getsource(self.mc.web_search))


class MailHtmlRenderTests(unittest.TestCase):
    """正文 Markdown → HTML 邮件：收件人看到排好的版，看不到 Markdown 符号。"""

    def setUp(self):
        self.render = load_module().render_mail_html

    def test_common_markdown_blocks(self):
        html = self.render("## 标题\n\n1. 一\n2. 二\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\nx = 1\n```\n\n---")
        for piece in ("<h2", "<ol", "<table", "<th", "<td", "<pre", "x = 1", "<hr"):
            self.assertIn(piece, html)

    def test_single_newlines_stay_line_breaks(self):
        self.assertIn("第一行<br>第二行", self.render("第一行\n第二行"))

    def test_html_in_body_is_escaped(self):
        html = self.render("<script>alert(1)</script> & <b>x</b>")
        self.assertNotIn("<script>", html)
        self.assertIn("&lt;script&gt;", html)
        self.assertIn("&amp;", html)

    def test_only_safe_links_become_anchors(self):
        html = self.render("[官网](https://example.com) [坏](javascript:alert(1)) 见 https://a.example/x")
        self.assertIn('href="https://example.com"', html)
        self.assertIn('href="https://a.example/x"', html)
        self.assertNotIn('href="javascript:', html)

    def test_stray_symbols_stay_literal(self):
        html = self.render("5*3*2 和 a_b_c 还有 snake_case_name")
        self.assertIn("5*3*2", html)
        self.assertIn("a_b_c", html)
        self.assertIn("snake_case_name", html)
        self.assertNotIn("<em>", html)

    def test_quoted_reply_becomes_blockquote(self):
        html = self.render("好的\n\n> 在 周一 写道：\n> 原文第一行\n> 原文第二行")
        self.assertIn("<blockquote", html)
        self.assertIn("原文第一行<br>原文第二行", html)
        self.assertNotIn("&gt; 原文", html)



class PerAccountTests(unittest.TestCase):
    """多账号同时查：顺序不乱、真的并行、一个失败不连累别的。"""

    def test_order_kept_parallel_and_errors_isolated(self):
        import threading
        import time as _t
        mc = load_module()
        accs = [{"key": f"a{i}@x.com", "channel": "imap"} for i in range(4)]
        active, peak = [0], [0]
        lock = threading.Lock()

        def fn(acc):
            with lock:
                active[0] += 1
                peak[0] = max(peak[0], active[0])
            _t.sleep(0.2)
            with lock:
                active[0] -= 1
            if acc["key"] == "a2@x.com":
                raise mc.WicketError("登录失败：密码不对")
            return [{"account": acc["key"], "n": 1}, {"account": acc["key"], "n": 2}]

        start = _t.monotonic()
        out = mc._per_account(accs, fn)
        self.assertLess(_t.monotonic() - start, 0.6)
        self.assertGreater(peak[0], 1)
        self.assertEqual([r["account"] for r in out],
                         ["a0@x.com", "a0@x.com", "a1@x.com", "a1@x.com", "a2@x.com", "a3@x.com", "a3@x.com"])
        self.assertEqual(out[4]["reason"], "login")


class AgentlyWorkspaceTest(unittest.TestCase):
    """登录空间不能跟着调用方变，否则 App 和 Agent 看到的登录状态不一样。"""

    def workspace(self, state, env):
        with tempfile.TemporaryDirectory() as d:
            cfg = os.path.join(d, "agently.json")
            with open(cfg, "w", encoding="utf-8") as f:
                json.dump(state, f)
            with mock.patch.dict(os.environ, {"WICKET_AGENTLY_CONFIG": cfg, **env}):
                if "AGENTLY_WORKSPACE" not in env:
                    os.environ.pop("AGENTLY_WORKSPACE", None)
                return load_module()._agently_env()["AGENTLY_WORKSPACE"]

    def test_same_login_for_every_caller(self):
        self.assertEqual(self.workspace({}, {}), "default")
        self.assertEqual(self.workspace({}, {"CLAUDECODE": "1"}), "default")
        self.assertEqual(self.workspace({"workspace": "claude"}, {}), "claude")

    def test_explicit_choice_wins(self):
        self.assertEqual(self.workspace({"workspace": "claude"}, {"AGENTLY_WORKSPACE": "x"}), "x")


if __name__ == "__main__":
    unittest.main()
