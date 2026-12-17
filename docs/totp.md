# 身份验证器（wicket totp）

Wicket 内置一个 TOTP 身份验证器（和 Google Authenticator、Authy 一样的 6 位动态码），
和邮箱放在同一个 App 里：登录要验证码时，邮件验证码和动态码都在这里拿。

## 存储

- **密钥**：存 macOS 登录钥匙串，服务名 `wicket-totp`，账户名 = 条目 id。只在算码时读，不出 wicket 进程。
- **条目信息**（不含密钥）：`~/.config/wicket/totp.json`（环境变量 `WICKET_TOTP_CONFIG` 可改），权限 600。
- 桌面端拿到的只有算好的码，拿不到密钥。Agent 授权层（`wicket mcp`）**不提供**动态码工具。

## 命令

都带 `--json`；成功 exit 0，失败 exit 2 且 stderr 一行 `错误: ...`。

### list

`wicket totp list --json` → 数组，按添加顺序：

```json
[{"id": "t_3f9a1c", "issuer": "GitHub", "account": "webkubor", "digits": 6, "period": 30,
  "algorithm": "SHA1", "added": "2026-12-07T15:00:00+08:00"}]
```

### codes

`wicket totp codes --json [--id ID]` → 数组：

```json
[{"id": "t_3f9a1c", "code": "482913", "next": "019274", "period": 30, "expires_at": 1796616030}]
```

`expires_at` 是当前码失效的 Unix 秒；`next` 是下一个周期的码（快过期时界面可以提前显示）。
界面在 `expires_at` 到点时再调一次，中间的倒计时自己算，不要每秒调。
某个条目的钥匙串读不到时，该元素是 `{"id": "...", "error": "..."}`，其他条目不受影响。

### add

`wicket totp add --json [--issuer I] [--account A]`，**密钥或链接从 stdin 读**（不进命令参数）。stdin 可以是：

- `otpauth://totp/...` 链接（扫码得到的就是它）；
- `otpauth-migration://offline?data=...`（Google Authenticator「转移账号」导出的二维码，一次多个）；
- 纯 Base32 密钥（空格、短横线会被去掉），这时 `--issuer` 必填。

→ `{"ok": true, "added": [条目...], "skipped": [{"label": "...", "reason": "已经有了"}]}`。
同一个 issuer + account + 密钥已存在时跳过，不重复添加。HOTP（计数器型）不支持，会进 skipped。

### rename

`wicket totp rename --json --id ID [--issuer I] [--account A]` → `{"ok": true, "item": {...}}`

### remove

`wicket totp remove --json --id ID` → `{"ok": true}`，同时删掉钥匙串里的密钥。

### site / icon（条目图标）

条目默认显示首字母圆标。想要站点自己的图标，有两条路：

- `wicket totp site --json --id ID --url 站点地址 [--insecure]` → `{"ok": true, "item": {...}}`
  记下站点地址，并从本机直接去这个站点取图标：先看首页声明的图标（矢量图优先，其次 apple-touch-icon、尺寸大的 icon），都没有再试 `/favicon.ico`。
  内网站点也能取。不经任何第三方图标服务，不会把「我在用哪些服务」报给外面。
  `--url ""` 清掉地址和取来的图标。站点用自签证书时会报证书不受信任，确认是自己的站点后加 `--insecure`。
- `wicket totp icon --json --id ID`，stdin 是图片的 `data:` 链接 → 自己指定图标；`--clear` 去掉图标。

图标存 `~/.config/wicket/totp-icons/`（权限 600），只收 PNG / JPG / GIF / ICO / WebP / SVG，上限 256 KB。
`list` 的每个条目多三个字段：`site`、`icon`（`data:` 链接，没有是空串）、`icon_source`（`site` / `manual` / 空串）。

## 从其他验证器导入

`wicket totp add` 的 stdin 除了单条密钥或链接，也收整份导出文件：

- 纯文本：每行一条 `otpauth://` 或 `otpauth-migration://` 链接（Aegis / 2FAS / Ente Auth 的「纯文本 / URI」导出），CRLF 也行；
- JSON：里面带 `otpauth://` 链接的（Bitwarden、1Password 导出），或带 `secret` 字段的未加密导出（Aegis、2FAS）。

一条坏了只跳过那一条，原因写在 `skipped` 里；重复的按「服务名 + 账号 + 密钥」去重。加密的导出认不出，要先在原 App 里导出成未加密格式。

```bash
wicket totp add --json < ~/Downloads/authenticator.txt
```

App 里在「身份验证器 → 导入」，拖入文件、选择文件或粘贴都行，页面上有各家验证器的导出步骤。导出文件是明文密钥，导入后记得删掉。
