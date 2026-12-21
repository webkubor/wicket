# Agent Mail（QQ）与 Cloudflare 转发地址

两件事，都是「邮件从别处来」：

- **Agent Mail**（<https://agent.qq.com>）：QQ 邮箱团队给 Agent 用的独立邮箱。Wicket 把它当成一个邮箱账号，和 Gmail、163 并排。
- **Cloudflare 转发地址**：在 Cloudflare Email Routing 里配的 `vex@你的域名 → 你的163邮箱` 这类规则。信本来就落在 163 里，Wicket 负责认出「这封是发给哪个转发地址的」，并能按转发地址筛选、授权。

## 一、Agent Mail 通道（channel = `agently`）

Wicket 不自己存 Agent Mail 的凭据，全部经腾讯官方命令行 `agently-cli`（`npm i -g @tencent-qqmail/agently-cli`），登录态在它自己的钥匙串条目里。

### 状态与登录

`wicket account agently-status --json` →

```json
{"installed": true, "version": "1.0.18", "logged_in": true,
 "email": "xxx@agent.qq.com", "aliases": ["xxx@agent.qq.com"],
 "error": "", "install_hint": "npm install -g @tencent-qqmail/agently-cli"}
```

- `installed=false`：本机没有 `agently-cli`，界面显示 `install_hint`。
- `logged_in=false`：`error` 说明原因（没登录过 / 登录过期）。

`wicket account agently-login --json` → 后台启动 `agently-cli auth login`，等它打印授权链接后立刻返回：

```json
{"ok": true, "url": "https://…", "log": "…/agently-login.log"}
```

界面用系统浏览器打开 `url`（微信扫码授权），然后每 3 秒查一次 `agently-status`，`logged_in` 变 true 即完成；2 分钟没完成就提示重试。链接原样使用，不要改写。

`wicket account agently-logout --json` → 只是让 Wicket 不再显示这个账号（写 `~/.config/wicket/agently.json` 的 `hidden: true`），不动 `agently-cli` 的登录态。再次 `agently-login` 或 `agently-status --show` 恢复显示。

### 账号与邮件

登录后 `wicket accounts --json` 多一个账号：

```json
{"key": "xxx@agent.qq.com", "email": "xxx@agent.qq.com", "display": "Agent Mail",
 "kind": "agently", "channel": "agently", "provider": "agentmail", "gmail": false, "enabled": true,
 "server": "agent.qq.com", "port": null}
```

`list` / `search` / `read` / `codes` / `stats` / `send` 对它都可用，行结构和 imap 通道一致：

- `uid` = Agent Mail 的 `message_id`（`msg_…`），`read` / `mark` 用 `--uid`。
- `body` 在列表里是摘要（snippet），不是全文。
- `stats`：`unread` 最多数到 50（`"unread_capped": true` 表示还有更多），`total` 为 null。
- `mark`：Agent Mail 没有标记接口，返回错误「Agent Mail 暂不支持标记已读 / 未读」。
- `send`：发件人是该 Agent Mail 地址时经 `agently-cli message +send` 发出。`agently-cli` 默认只返回「待确认」不发出；Wicket 在用户确认后（`--yes` / 界面里点发送）带 `--confirmed` 调用，返回不是「已排队」就报错。

登录过期时这个账号的元素是 `{"account": "...", "error": "Agent Mail 登录过期，请重新登录", "reason": "login"}`。

`WICKET_CHANNELS` 新增取值 `agently`；桌面端、授权层、日报默认用 `imap,agently,lark`（已接入的飞书 / Lark 账号也算）。

## 二、转发地址（wicket alias）

### 连接 Cloudflare 的两种方式

1. **用 Cloudflare 账号授权（推荐）**：经 Cloudflare 官方命令行 `wrangler` 的浏览器授权。Wicket 不保存令牌，每次同步时向 `wrangler` 现要（它自己续期）。
   申请的权限：`zone:read`、`email_routing:write`、`account:read`、`user:read`。Cloudflare 给命令行的邮件路由权限只有「读写」一档，Wicket 只发读取请求，不改任何规则。
2. **粘贴只读 API 令牌**：权限选 **Zone → Zone → Read** 和 **Zone → Email Routing Rules → Read**。令牌存钥匙串（服务名 `wicket-cloudflare`，账户名 `api-token`），只从 stdin 读。

同步结果存 `~/.config/wicket/aliases.json`（`WICKET_ALIAS_CONFIG` 可改），不含令牌。

### 命令（都带 `--json`；失败 exit 2，stderr 一行 `错误: ...`）

- `wicket alias status --json` →

```json
{"connected": true, "auth": "wrangler", "synced_at": "…", "count": 11, "zones": ["example.org"],
 "wrangler": {"installed": true, "logged_in": true, "install_hint": "npm install -g wrangler"}}
```

  `auth`：`wrangler` / `token` / `""`（没连接）。这条命令要问一次 wrangler，约 1–2 秒。

- `wicket alias login --json` → 后台启动 Cloudflare 授权，返回 `{"ok": true, "url": "https://dash.cloudflare.com/oauth2/…"}`。
  界面用系统浏览器打开 `url`，用户点「允许」后，每 3 秒查一次 `status`，`wrangler.logged_in` 变 true 就调用 `connect --wrangler`；2 分钟没完成提示重试。
  `wrangler.logged_in` 本来就是 true 时不用 `login`，直接 `connect --wrangler`。
- `wicket alias connect --json --wrangler` → 用已授权的 Cloudflare 账号同步一次并记下连接方式，返回同 `sync`。域名多时要 10–30 秒，界面要有进行中状态。
- `wicket alias connect --json`（不带 `--wrangler`），stdin 是 API 令牌 → 验证后存钥匙串并同步，返回同 `sync`。
- `wicket alias sync --json` → 重新拉取：

```json
{"ok": true, "synced_at": "2026-12-08T15:00:00+08:00",
 "aliases": [
   {"address": "vex@example.org", "zone": "example.org", "target": "sample65@163.com",
    "action": "forward", "enabled": true, "catch_all": false, "label": ""},
   {"address": "*@example.org", "zone": "example.org", "target": "sample65@163.com",
    "action": "forward", "enabled": true, "catch_all": true, "label": ""}
 ],
 "skipped": [{"address": "claude@example.org", "reason": "交给 Worker 处理，不进邮箱"}]}
```

- `wicket alias list --json [--account A]` → 上面的 `aliases` 数组（只读本地文件，不联网）；`--account` 只留转发到这个邮箱的。
- `wicket alias label --json --address vex@example.org --label 小V` → 给转发地址起个显示名（空串清除）。
- `wicket alias add --json --address a@b.com --target me@163.com [--label L]` / `wicket alias remove --json --address a@b.com` → 手动登记 / 删除一条（不用 Cloudflare 的转发服务也能用；`source: "manual"`）。
- `wicket alias disconnect --json` → 忘掉连接方式并删钥匙串里的令牌（不会登出 wrangler），保留已同步的列表。

### 邮件上的变化

imap 通道的 `list` / `search` 每行多两个字段：

```json
{"to": "vex@example.org", "alias": "vex@example.org"}
```

- `to`：收件人地址（To 头里的地址，逗号分隔，最多 5 个）。
- `alias`：这封信是经哪个转发地址来的；不是转发来的就是 `""`。命中 catch-all 时是实际的收件地址（如 `anything@example.org`）。

`wicket list|search --alias vex@example.org`：只看发给这个转发地址的信（服务器端按收件人搜）。`--account` 省略时自动用它转发到的邮箱。

`read --json` 的结果同样带 `alias`。

### Agent 授权

授权的过滤条件多一项「收件地址」：`request_access` / `gate grant` 新增 `recipient`（包含匹配，不区分大小写）。
例：只让 `vex` 这个 Agent 读发给 `vex@example.org` 的信。

- `wicket gate grant … --recipient vex@example.org`
- grant / request 的 `filter` 变成 `{"sender": "", "subject": "", "recipient": "vex@example.org"}`（旧数据没有 `recipient` 视为空）。
