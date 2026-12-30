# wicket JSON 契约

桌面端、TUI 和 Agent 都只通过 `wicket <命令> --json` 读写邮件，不直接碰邮箱服务器或凭据。
本文件是两边共同遵守的数据格式；改字段先改这里。

- 所有命令成功时退出码 0，stdout 是一段 JSON。
- 失败时退出码非 0，stderr 是一行中文错误（`错误: ...`），stdout 为空。
- 多账号命令（不带 `--account`）里，单个账号失败不会让整条命令失败，
  而是在数组里放一个 `{"account": "...", "error": "..."}` 元素。
  登录失败（密码失效、被撤销）时元素多一个 `"reason": "login"`，界面据此提示更换密码。
- `uid` 只对 `channel == "imap"` 的账号有意义（IMAP 服务器上的邮件唯一号，字符串）。
  其他通道用 `index`（列表里的序号，0 = 最新）。桌面端优先用 `uid`。

## accounts

`wicket accounts --json` → 数组：

```json
[{"key": "sample65@gmail.com", "email": "sample65@gmail.com", "display": "sample65@gmail.com",
  "kind": "imap", "channel": "imap", "provider": "gmail", "gmail": true, "enabled": true}]
```

`channel` 取值：`imap`（直连服务器，推荐）、`agently`（Agent Mail，见 [agent-mail-and-aliases.md](agent-mail-and-aliases.md)）、`mail`（Apple Mail）、`web`（浏览器网页）。
imap 通道的 `list` / `search` 每行另有 `to`（收件地址）和 `alias`（经哪个转发地址来的，没有就是空串）。

## list / search

`wicket list --json [--account A] [--folder INBOX] [--limit 20]`
`wicket search --json --query Q [--scope subject|sender|body] [--account A] [--limit 20]`
→ 数组，按时间从新到旧：

```json
[{"account": "sample65@gmail.com", "channel": "imap", "index": 0, "uid": "48213",
  "date": "2026-12-07T09:12:03+08:00", "sender": "GitHub <noreply@github.com>",
  "subject": "...", "read": false, "folder": "INBOX"}]
```

`read` 为 `null` 表示该通道拿不到已读状态。imap 通道的 `date` 是 ISO 8601。

## read

`wicket read --json --account A (--uid U | --id N) [--folder INBOX]` → 对象：

```json
{"account": "...", "channel": "imap", "uid": "48213", "folder": "INBOX",
 "subject": "...", "sender": "...", "to": "...", "cc": "", "date": "...",
 "body": "纯文本正文", "html": "<p>原始 HTML，可能为空</p>", "codes": ["482913"]}
```

IMAP 账号另有回信要用的 `reply_to`（对方指定的回信地址）、`message_id`、`references`，没有就是空字符串。

`codes` 是从正文里提取到的验证码，没有就是空数组。读信**不会**自动标记已读。

## mark

`wicket mark --json --account A (--uid U | --id N) (--read | --unread)` → `{"ok": true, "read": true}`

## stats

`wicket stats --json [--account A] [--folder INBOX]` → 数组：

```json
[{"account": "...", "channel": "imap", "folder": "INBOX", "total": 1520, "unread": 12}]
```

`total` / `unread` 拿不到时为 `null`，不要显示成 0。

## codes

`wicket codes --json [--account A] [--query 关键词] [--limit 3]` → 数组（不给 `--query` 时主题按中英文关键词找：验证码、校验码、动态码、verification、verify、sign-in code、passcode、OTP 等，英文按整词匹配）：

```json
[{"account": "...", "uid": "48213", "date": "...", "sender": "...", "subject": "...", "codes": ["482913"]}]
```

## replies

`wicket replies --json [--account A] [--limit 50] [--all]` → 数组，新的在前。来源是各账号（imap / lark / agently）「已发送」里的回复类邮件：带 `In-Reply-To` / `References`，或主题以 `Re:` / `回复:` / `答复:` 开头；再加上 Agent 授权层里回复类的草稿记录（只读 `gate/drafts`）。

```json
[{"account": "...", "channel": "lark", "uid": "...", "folder": "sent", "index": 0, "date": "...",
  "subject": "Re: ...", "to": "...", "sender": "...", "read": true,
  "replied": true, "reply": {"date": "...", "sender": "...", "subject": "...", "uid": "...", "folder": "INBOX"},
  "agent": null, "is_reply": true, "source": "mailbox"}]
```

- `--all`：列出全部已发送（每个账号最近 60 封）和全部 Agent 草稿，不只回复类；`is_reply` 标出哪些是回信。桌面端「已发送」用它。
- `replied`：同线程里这封之后有没有对方来信。认线程先看来信的 `In-Reply-To` / `References` 是否含这封的 Message-ID（IMAP 能拿到），否则看去掉前缀后主题相同且来信发件人是这封的收件人。只看每个账号最近 150 封收件箱。
- `agent`：`{"name", "draft_id", "status"}`，`status` 为 `sent`（Agent 代发）/ `pending`（待你确认）/ `failed`。
- `source: "gate"`：只在草稿记录里的行（待确认，或已发出但邮箱已发送里没对上），`uid` 为 `null`，`channel` 为 `gate`，打不开正文。
- 单个账号失败照例是 `{"account", "error", "reason"?}`，排在最后。

## send

`wicket send --json --from A --to T [--cc C] --subject S --body B --yes`
→ `{"ok": true}`。`--from` 是 imap 账号时自动用该账号的 SMTP 和凭据；不带 `--yes` 只返回预览
`{"ok": true, "preview": true, ...}`，不发送。预览里 `body` 是原文，`html` 是排版后的 HTML（桌面端写信预览直接显示它）。

正文可以写 Markdown（标题、加粗、斜体、列表、链接、`>` 引用、表格、代码块、分隔线）。发出时排成 HTML 邮件，另附原文作纯文本一份（multipart/alternative），收件人看不到 Markdown 符号；单个换行保留成换行。正文里的 HTML 标签按文字显示，不会生效；只有 http(s) 和 mailto 链接会变成可点的链接。Agent Mail 账号以 HTML 格式交给 `agently-cli`。

加 `--extras-stdin` 时从标准输入读一个 JSON（只在带 `--yes` 时需要）：

```json
{"in_reply_to": "<回的那封信的 message_id>", "references": "<那封信的 references>",
 "attachments": [{"name": "报价.pdf", "type": "application/pdf", "data": "<base64>"}]}
```

三项都可以不给。`in_reply_to` / `references` 只对 IMAP 账号生效；飞书 / Lark 和 Agent Mail 经官方命令行发送，仍是一封新邮件。附件合计不超过 20 MB，格式不对或超限时直接报错，不会发出。

## account（绑定邮箱）

桌面端「添加邮箱」用。账号存在 `~/.config/wicket/imap.json`，密码存进 macOS 钥匙串（服务名 wicket，账户名 = 邮箱），配置里只有引用 `keychain://wicket/<邮箱>`。

`wicket account providers --json` → 数组，界面据此画服务商选项和获取密码的步骤：

```json
[{"id": "gmail", "label": "Gmail", "domains": ["gmail.com", "googlemail.com"],
  "password_label": "应用专用密码", "help_url": "https://myaccount.google.com/apppasswords",
  "steps": ["先在 Google 账号里开启两步验证", "..."]}]
```

`wicket account add --json --email E [--provider gmail|163|126|qq] [--display 名字]`
**密码从 stdin 读**（一行，空格会被去掉），不能放在参数里（`ps` 看得见）。
先用这个密码真登录一次 IMAP，通过了才写进钥匙串和配置；失败什么都不写。
→ `{"ok": true, "created": true, "account": {accounts 里的一项}}`。`created=false` 表示这个邮箱本来就有，这次是更新密码。
失败：exit 2，stderr `错误: ...`，带上该服务商的提示（比如「Gmail 要用应用专用密码，不是登录密码」）。
自定义域名（如公司 Google Workspace）要带 `--provider`。

`wicket account test --json --email E` → `{"ok": true}`；登录失败 exit 2 + stderr。

`wicket account remove --json --email E` → `{"ok": true, "secret": "secret://email/..."}`。
从 wicket 移除，并删掉钥匙串里的密码 → `{"ok": true, "secret": "keychain://...", "secret_deleted": true}`。
旧配置里的 kyvault 引用不会被删。

`wicket account migrate --json --email E` 把旧配置里 kyvault 的密码搬进钥匙串：先验证能登录，再写钥匙串、改配置。
→ `{"ok": true, "migrated": true, "secret": "keychain://...", "previous": "secret://..."}`

`wicket account discover --json` → 本机其他邮件 App 里登录过的邮箱，桌面端用来一键填地址：

```json
[{"email": "sample1@example.org", "provider": "163", "source": "网易邮箱大师", "bound": false}]
```

只读网易邮箱大师的数据目录名，不读邮件和密码。`bound=true` 表示已经绑定过。`provider` 认不出时为 `null`。
