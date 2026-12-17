import base64
import importlib.machinery
import importlib.util
import io
import json
import os
import stat
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "wicket-totp"


def load():
    loader = importlib.machinery.SourceFileLoader("mailtotp_under_test", str(SCRIPT))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


T = load()
RFC_SHA1 = b"12345678901234567890"
RFC_SHA256 = b"12345678901234567890123456789012"
RFC_SHA512 = RFC_SHA1 * 3 + b"1234"


def _varint(n):
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        out.append(b | (0x80 if n else 0))
        if not n:
            return bytes(out)


def _field(num, val):
    if isinstance(val, int):
        return _varint(num << 3) + _varint(val)
    return _varint(num << 3 | 2) + _varint(len(val)) + val


def migration_uri(params):
    payload = b""
    for p in params:
        body = (_field(1, p["secret"]) + _field(2, p["name"].encode()) + _field(3, p.get("issuer", "").encode())
                + _field(4, p.get("alg", 1)) + _field(5, p.get("digits", 1)) + _field(6, p.get("type", 2)))
        payload += _field(1, body)
    payload += _field(2, 1)
    from urllib.parse import quote
    return "otpauth-migration://offline?data=" + quote(base64.b64encode(payload).decode(), safe="")


class FakeKeychain:
    def __init__(self):
        self.store = {}
        self.commands = []

    def run(self, cmd, input=None, **kw):
        self.commands.append((list(cmd), input))
        if cmd[1:] == ["-i"]:
            import shlex
            parts = shlex.split(input)
            acct = parts[parts.index("-a") + 1]
            self.store[acct] = parts[parts.index("-w") + 1]
            return mock.Mock(returncode=0, stdout="")
        acct = cmd[cmd.index("-a") + 1]
        if cmd[1] == "find-generic-password":
            if acct in self.store:
                return mock.Mock(returncode=0, stdout=self.store[acct] + "\n")
            return mock.Mock(returncode=44, stdout="")
        if cmd[1] == "delete-generic-password":
            return mock.Mock(returncode=0 if self.store.pop(acct, None) else 44)
        raise AssertionError(cmd)


class AlgorithmTest(unittest.TestCase):
    def test_rfc6238_vectors(self):
        # RFC 6238 附录 B，8 位
        cases = [
            (59, "94287082", "46119246", "90693936"),
            (1111111109, "07081804", "68084774", "25091201"),
            (1234567890, "89005924", "91819424", "93441116"),
            (20000000000, "65353130", "77737706", "47863826"),
        ]
        for t, s1, s256, s512 in cases:
            self.assertEqual(T.totp_at(RFC_SHA1, t, 8, 30, "SHA1")["code"], s1)
            self.assertEqual(T.totp_at(RFC_SHA256, t, 8, 30, "SHA256")["code"], s256)
            self.assertEqual(T.totp_at(RFC_SHA512, t, 8, 30, "SHA512")["code"], s512)

    def test_next_and_expiry(self):
        r = T.totp_at(RFC_SHA1, 59, 8)
        self.assertEqual(r["expires_at"], 60)
        self.assertEqual(r["next"], T.totp_at(RFC_SHA1, 60, 8)["code"])

    def test_b32_lenient(self):
        secret = T.b32encode(RFC_SHA1)
        spaced = " ".join(secret[i:i + 4] for i in range(0, len(secret), 4)).lower()
        self.assertEqual(T.b32decode(spaced), RFC_SHA1)
        self.assertEqual(T.b32decode(secret[:8] + "-" + secret[8:] + "===="), RFC_SHA1)
        with self.assertRaises(T.TotpError):
            T.b32decode("not base32!!")
        with self.assertRaises(T.TotpError):
            T.b32decode("ABCD")


class ParseTest(unittest.TestCase):
    def test_otpauth(self):
        s = T.b32encode(RFC_SHA1)
        p = T.parse_otpauth(f"otpauth://totp/GitHub:webkubor?secret={s}&issuer=GitHub")
        self.assertEqual((p["issuer"], p["account"], p["digits"], p["period"], p["algorithm"]),
                         ("GitHub", "webkubor", 6, 30, "SHA1"))
        p = T.parse_otpauth(f"otpauth://totp/ACME%20Co:a%40b.com?secret={s}&digits=8&period=60&algorithm=sha256")
        self.assertEqual((p["issuer"], p["account"], p["digits"], p["period"], p["algorithm"]),
                         ("ACME Co", "a@b.com", 8, 60, "SHA256"))

    def test_otpauth_errors(self):
        with self.assertRaises(T.TotpError):
            T.parse_otpauth("otpauth://totp/x?issuer=a")
        with self.assertRaises(T.TotpError):
            T.parse_otpauth("otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&algorithm=MD5")
        items = T.parse_input("otpauth://hotp/Bank:me?secret=JBSWY3DPEHPK3PXP&counter=1", None, None)
        self.assertIsInstance(items[0], T._Skip)

    def test_raw_secret_needs_issuer(self):
        with self.assertRaises(T.TotpError):
            T.parse_input("JBSWY3DPEHPK3PXP", None, None)
        items = T.parse_input("JBSW Y3DP EHPK 3PXP", "AWS", "root")
        self.assertEqual((items[0]["issuer"], items[0]["account"]), ("AWS", "root"))

    def test_migration(self):
        uri = migration_uri([
            {"secret": RFC_SHA1, "name": "a@gmail.com", "issuer": "Google"},
            {"secret": RFC_SHA256, "name": "GitHub:webkubor", "alg": 2, "digits": 2},
            {"secret": RFC_SHA1, "name": "bank", "type": 1},
        ])
        items = T.parse_input(uri, None, None)
        self.assertEqual(len(items), 3)
        self.assertEqual((items[0]["issuer"], items[0]["account"], items[0]["secret"]), ("Google", "a@gmail.com", RFC_SHA1))
        self.assertEqual((items[1]["issuer"], items[1]["account"], items[1]["algorithm"], items[1]["digits"]),
                         ("GitHub", "webkubor", "SHA256", 8))
        self.assertIsInstance(items[2], T._Skip)

    def test_migration_plus_not_space(self):
        # 未转义的 + 不能被当成空格
        uri = migration_uri([{"secret": b"\xfb\xff" * 8, "name": "x", "issuer": "Y"}]).replace("%2B", "+")
        items = T.parse_input(uri, None, None)
        self.assertEqual(items[0]["secret"], b"\xfb\xff" * 8)

    def test_export_file_many_links(self):
        # 其他验证器导出的纯文本：每行一条链接，CRLF 换行，夹着一条坏链接和一条 HOTP
        s = T.b32encode(RFC_SHA1)
        text = "\r\n".join([
            f"otpauth://totp/GitHub:me?secret={s}&issuer=GitHub",
            f"otpauth://totp/Google:a%40b.com?secret={s}&issuer=Google&period=30",
            "otpauth://totp/Broken:x?issuer=Broken",
            f"otpauth://hotp/Bank:me?secret={s}&counter=1",
            "",
        ])
        items = T.parse_input(text, None, None)
        good = [i for i in items if isinstance(i, dict)]
        skips = [i for i in items if isinstance(i, T._Skip)]
        self.assertEqual([(i["issuer"], i["account"]) for i in good], [("GitHub", "me"), ("Google", "a@b.com")])
        self.assertEqual(len(skips), 2)
        self.assertIn("secret", skips[0].reason)

    def test_export_json_with_links_and_aegis(self):
        s = T.b32encode(RFC_SHA1)
        bw = json.dumps({"items": [{"name": "GitHub", "login": {"totp": f"otpauth://totp/GitHub:me?secret={s}&issuer=GitHub"}},
                                   {"name": "no 2fa", "login": {"totp": None}}]})
        items = T.parse_input(bw, None, None)
        self.assertEqual([(i["issuer"], i["account"]) for i in items], [("GitHub", "me")])
        aegis = json.dumps({"version": 1, "db": {"entries": [
            {"type": "totp", "name": "me@x.com", "issuer": "Cloudflare", "info": {"secret": s, "algo": "SHA1", "digits": 6, "period": 30}},
            {"type": "hotp", "name": "n", "issuer": "Bank", "info": {"secret": s, "algo": "SHA1", "digits": 6, "counter": 0}},
        ]}})
        items = T.parse_input(aegis, None, None)
        self.assertEqual((items[0]["issuer"], items[0]["account"]), ("Cloudflare", "me@x.com"))
        self.assertIsInstance(items[1], T._Skip)
        with self.assertRaises(T.TotpError):
            T.parse_input('{"db": "encrypted-blob"}', None, None)


class CommandBase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.cfg = Path(self.tmp.name) / "totp.json"
        self.env = mock.patch.dict(os.environ, {"WICKET_TOTP_CONFIG": str(self.cfg)})
        self.env.start()
        self.kc = FakeKeychain()
        self.run_patch = mock.patch.object(T.subprocess, "run", side_effect=self.kc.run)
        self.run_patch.start()

    def tearDown(self):
        self.run_patch.stop()
        self.env.stop()
        self.tmp.cleanup()

    def call(self, *argv, stdin=""):
        out, err = io.StringIO(), io.StringIO()
        with mock.patch.object(T.sys, "stdin", io.StringIO(stdin)), redirect_stdout(out), redirect_stderr(err):
            code = T.main(list(argv))
        return code, (json.loads(out.getvalue()) if out.getvalue() else None), err.getvalue()


class CommandTest(CommandBase):
    def test_add_list_codes_rename_remove(self):
        s = T.b32encode(RFC_SHA1)
        code, res, _ = self.call("totp", "add", "--json", stdin=f"otpauth://totp/GitHub:me?secret={s}")
        self.assertEqual(code, 0)
        self.assertEqual(len(res["added"]), 1)
        item_id = res["added"][0]["id"]
        # 密钥只经 stdin 给 security，不进参数；配置里没有密钥
        for cmd, stdin in self.kc.commands:
            self.assertNotIn(s, " ".join(cmd))
        self.assertIn(s, self.kc.commands[0][1])
        self.assertNotIn(s, self.cfg.read_text())
        self.assertEqual(stat.S_IMODE(self.cfg.stat().st_mode), 0o600)

        _, listed, _ = self.call("list", "--json")
        self.assertEqual(listed[0]["issuer"], "GitHub")
        self.assertNotIn("fp", listed[0])

        with mock.patch.object(T.time, "time", return_value=59):
            _, codes, _ = self.call("codes", "--json")
        self.assertEqual(codes, [{"id": item_id, "code": "287082", "next": "359152", "period": 30, "expires_at": 60}])

        _, res, _ = self.call("rename", "--json", "--id", item_id, "--issuer", "GitHub 工作")
        self.assertEqual(res["item"]["issuer"], "GitHub 工作")

        code, res, _ = self.call("remove", "--json", "--id", item_id)
        self.assertEqual((code, res), (0, {"ok": True}))
        self.assertEqual(self.kc.store, {})
        self.assertEqual(self.call("list")[1], [])

    def test_duplicates_skipped(self):
        s = T.b32encode(RFC_SHA1)
        self.call("add", stdin=s, )  # 没有 issuer -> 失败
        code, _, err = self.call("add", stdin=s)
        self.assertEqual(code, 2)
        self.assertTrue(err.startswith("错误: "))
        self.call("add", "--issuer", "AWS", stdin=s)
        _, res, _ = self.call("add", "--issuer", "AWS", stdin=s)
        self.assertEqual(res["added"], [])
        self.assertEqual(res["skipped"][0]["reason"], "已经有了")
        # 同名不同密钥可以加
        _, res, _ = self.call("add", "--issuer", "AWS", stdin=T.b32encode(RFC_SHA256))
        self.assertEqual(len(res["added"]), 1)

    def test_codes_missing_keychain_item(self):
        _, res, _ = self.call("add", "--issuer", "A", stdin=T.b32encode(RFC_SHA1))
        _, res2, _ = self.call("add", "--issuer", "B", stdin=T.b32encode(RFC_SHA256))
        self.kc.store.pop(res["added"][0]["id"])
        _, codes, _ = self.call("codes")
        self.assertIn("error", codes[0])
        self.assertIn("code", codes[1])

    def test_unknown_id(self):
        code, _, err = self.call("remove", "--id", "t_nope")
        self.assertEqual(code, 2)
        self.assertIn("没有这个条目", err)


PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 40
SVG = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>'
ICO = b"\x00\x00\x01\x00" + b"\0" * 40
HOME = b"""<html><head><base href="/app/">
<link rel="stylesheet" href="x.css">
<link rel="shortcut icon" href="/favicon.ico">
<link rel="icon" sizes="16x16" href="small.png">
<link rel="apple-touch-icon" sizes="180x180" href="https://cdn.corp.test/touch.png">
<link rel="icon" type="image/svg+xml" href="logo.svg">
</head></html>"""


class IconTest(CommandBase):
    """图标：从站点取、自己指定、清除。不联网，http_fetch 换成假的。"""

    def setUp(self):
        super().setUp()
        self.item_id = self.call("totp", "add", "--json", "--issuer", "GitLab",
                                 stdin=T.b32encode(RFC_SHA1))[1]["added"][0]["id"]
        self.pages = {}
        self.fetched = []

        def fake_fetch(url, limit, insecure=False, timeout=12):
            self.fetched.append((url, insecure))
            body = self.pages.get(url)
            if isinstance(body, Exception):
                raise body
            if body is None:
                raise T.TotpError("站点返回 404")
            return body, url

        self.fetch_patch = mock.patch.object(T, "http_fetch", side_effect=fake_fetch)
        self.fetch_patch.start()

    def tearDown(self):
        self.fetch_patch.stop()
        super().tearDown()

    def site(self, url, *extra):
        return self.call("totp", "site", "--json", "--id", self.item_id, "--url", url, *extra)

    def test_new_item_has_no_icon(self):
        item = self.call("list")[1][0]
        self.assertEqual((item["site"], item["icon"], item["icon_source"]), ("", "", ""))

    def test_site_prefers_svg_then_touch_icon_and_resolves_base(self):
        self.pages = {"https://git.corp.test": HOME, "https://git.corp.test/app/logo.svg": SVG}
        code, res, _ = self.site("git.corp.test")
        self.assertEqual(code, 0)
        item = res["item"]
        self.assertEqual((item["site"], item["icon_source"]), ("https://git.corp.test", "site"))
        self.assertEqual(item["icon"], "data:image/svg+xml;base64," + base64.b64encode(SVG).decode())
        self.assertEqual(self.call("list")[1][0]["icon"], item["icon"])
        icon = next((Path(self.tmp.name) / "totp-icons").iterdir())
        self.assertEqual(stat.S_IMODE(icon.stat().st_mode), 0o600)
        # svg 取不到时退到 apple-touch-icon（跨域的绝对地址）
        self.pages = {"https://git.corp.test": HOME, "https://cdn.corp.test/touch.png": PNG}
        self.assertTrue(self.site("git.corp.test")[1]["item"]["icon"].startswith("data:image/png;base64,"))

    def test_falls_back_to_favicon_and_skips_html_error_pages(self):
        self.pages = {"http://192.0.2.10:8080/login": b"<html><link rel=icon href=/i.png></html>",
                      "http://192.0.2.10:8080/i.png": b"<html>Not Found</html>",
                      "http://192.0.2.10:8080/favicon.ico": ICO}
        code, res, _ = self.site("http://192.0.2.10:8080/login")
        self.assertEqual(code, 0)
        self.assertTrue(res["item"]["icon"].startswith("data:image/x-icon;base64,"))

    def test_home_page_unreachable_still_tries_favicon(self):
        self.pages = {"https://git.corp.test/favicon.ico": PNG}
        self.assertEqual(self.site("git.corp.test")[0], 0)

    def test_address_without_scheme_falls_back_to_http(self):
        self.pages = {"http://192.0.2.10:8080/favicon.ico": PNG}
        code, res, _ = self.site("192.0.2.10:8080")
        self.assertEqual((code, res["item"]["site"]), (0, "http://192.0.2.10:8080"))
        self.assertEqual(self.site("https://192.0.2.10:8080")[0], 2)

    def test_no_icon_anywhere_fails_without_changing_item(self):
        self.pages = {"https://git.corp.test": b"<html></html>"}
        code, _res, err = self.site("git.corp.test")
        self.assertEqual(code, 2)
        self.assertIn("没找到能用的图标", err)
        self.assertEqual(self.call("list")[1][0]["site"], "")

    def test_untrusted_cert_fails_until_insecure(self):
        self.pages = {"https://git.corp.test": T._CertError("站点证书不受信任")}
        code, _res, err = self.site("git.corp.test")
        self.assertEqual(code, 2)
        self.assertIn("证书", err)
        self.pages = {"https://git.corp.test": HOME, "https://git.corp.test/app/logo.svg": SVG}
        self.assertEqual(self.site("git.corp.test", "--insecure")[0], 0)
        self.assertTrue(all(insecure for _url, insecure in self.fetched[-2:]))

    def test_rejects_non_web_addresses(self):
        for bad in ("ftp://x.test", "file:///etc/passwd", "https://user:pw@x.test", "javascript:alert(1)"):
            code, _res, err = self.site(bad)
            self.assertEqual(code, 2, bad)
            self.assertIn("站点地址不对", err)
        self.assertEqual(self.fetched, [])

    def test_manual_icon_from_stdin_then_clear(self):
        uri = "data:image/png;base64," + base64.b64encode(PNG).decode()
        code, res, _ = self.call("totp", "icon", "--json", "--id", self.item_id, stdin=uri)
        self.assertEqual((code, res["item"]["icon"], res["item"]["icon_source"]), (0, uri, "manual"))
        res = self.call("totp", "icon", "--json", "--id", self.item_id, "--clear")[1]
        self.assertEqual((res["item"]["icon"], res["item"]["icon_source"]), ("", ""))
        self.assertEqual(list((Path(self.tmp.name) / "totp-icons").iterdir()), [])

    def test_manual_icon_rejects_non_images_and_oversize(self):
        bad = "data:text/html;base64," + base64.b64encode(b"<html><script>1</script></html>").decode()
        code, _res, err = self.call("totp", "icon", "--json", "--id", self.item_id, stdin=bad)
        self.assertEqual(code, 2)
        self.assertIn("不是图片", err)
        big = "data:image/png;base64," + base64.b64encode(PNG + b"\0" * T.ICON_MAX).decode()
        code, _res, err = self.call("totp", "icon", "--json", "--id", self.item_id, stdin=big)
        self.assertEqual(code, 2)

    def test_clearing_site_keeps_manual_icon_but_drops_fetched_one(self):
        self.pages = {"https://git.corp.test/favicon.ico": PNG}
        self.site("git.corp.test")
        item = self.site("")[1]["item"]
        self.assertEqual((item["site"], item["icon"]), ("", ""))
        uri = "data:image/png;base64," + base64.b64encode(PNG).decode()
        self.call("totp", "icon", "--json", "--id", self.item_id, stdin=uri)
        self.assertEqual(self.site("")[1]["item"]["icon"], uri)

    def test_remove_deletes_icon_file(self):
        self.pages = {"https://git.corp.test/favicon.ico": PNG}
        self.site("git.corp.test")
        self.call("totp", "remove", "--json", "--id", self.item_id)
        self.assertEqual(list((Path(self.tmp.name) / "totp-icons").iterdir()), [])


if __name__ == "__main__":
    unittest.main()
