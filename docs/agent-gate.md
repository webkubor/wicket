# Agent 授权层（wicket gate / wicket mcp）

你自己读写邮件不受限制（桌面端、TUI、`wicket` 命令）。
Agent 只能经 `wicket mcp --agent <名字>` 这个 MCP 入口读写，每一步都要先有你批准的授权。

## 三条规矩

1. **先申请，后读写**：Agent 没有授权时调任何读写工具，都会得到「未授权」，
   它可以调 `request_access` 提交申请。申请会弹 macOS 通知，桌面端弹出审批框。
2. **授权有范围**：哪些账号、能做什么（`read` 读 / `mark` 标已读 / `draft` 写草稿 / `send` 直接发信）、
   只看哪些发件人或主题（可选）、多久过期。过期或被撤销立刻失效。
3. **发信默认过你的手**：只有 `draft` 授权时，Agent 写的信在桌面端「等你确认发送的信」里等你看过、点「发送」才发出。
   你给了某个发件账号的 `send`（直接发信）授权，它用这个账号调 `create_draft` 时信会立即发出，不再等你确认；
   授权照样有时长、可随时撤销。不管哪种方式发出的信，都列在「Agent 授权 → 已发送」里：哪天、哪个 Agent、发给谁、正文，以及是你确认的还是它直接发的。

每次 Agent 调用（允许、拒绝、待批）都写进审计日志。

## 边界（诚实说明）

这是**策略层**，不是操作系统级隔离。一个能跑 shell 的 Agent 仍然可以直接执行 `wicket list`
或 `security find-generic-password -s wicket -w` 读钥匙串绕过它。要让授权真正生效，给 Agent 只配 MCP 入口、不给它 shell，
或在 Agent 的权限设置里禁掉 `wicket` / `security` 命令。Agent 名字由 MCP 配置声明，不做身份校验。

## 存储

目录 `~/.config/wicket/gate/`（环境变量 `WICKET_GATE_DIR` 可改），权限 700：

| 文件 | 内容 |
|---|---|
| `requests.json` | 申请（pending / approved / denied） |
| `grants.json` | 授权（含已过期、已撤销，状态由 `status` 字段算出） |
| `drafts/<id>.json` | 草稿（pending / sent / rejected / failed）；已发出的带 `sent_by`（`user` 或 Agent 名字） |
| `audit.jsonl` | 审计日志，一行一条，只追加 |

审计日志不记录邮件正文和验证码，只记录动作、账号、邮件 uid、结果。

## 数据结构

```json
// 申请
{"id": "r_8f3a2c", "agent": "claude-code", "accounts": ["sample65@163.com"],
 "actions": ["read"], "filter": {"sender": "github.com", "subject": ""},
 "hours": 24, "reason": "找 GitHub 登录验证码", "created": "2026-12-07T10:00:00+08:00",
 "status": "pending", "decided": null, "grant_id": null}

// 授权
{"id": "g_41b9d0", "agent": "claude-code", "accounts": ["sample65@163.com"],
 "actions": ["read"], "filter": {"sender": "github.com", "subject": ""},
 "created": "...", "expires": "2026-12-08T10:00:00+08:00", "revoked": null,
 "status": "active", "request_id": "r_8f3a2c"}

// 草稿
{"id": "d_77e012", "agent": "claude-code", "from": "sample65@163.com", "to": "a@b.com",
 "cc": "", "subject": "...", "body": "...", "created": "...",
 "status": "pending", "decided": null, "error": null}

// 审计
{"ts": "...", "agent": "claude-code", "tool": "read_message", "account": "sample65@163.com",
 "target": "1521535068", "decision": "allow", "grant_id": "g_41b9d0", "detail": ""}
```

`accounts` 里写 `"*"` 表示全部账号。`filter` 的两个字段是不区分大小写的包含匹配，空字符串表示不限。
`status` 取值：授权 `active` / `expired` / `revoked`；`decision` 取值 `allow` / `deny` / `pending` / `error`。

## 用户侧命令（桌面端调用）

都带 `--json`，成功 exit 0，失败 exit 非 0 且 stderr 一行 `错误: ...`。

| 命令 | 输出 |
|---|---|
| `wicket gate status --json` | `{"requests": [待批申请], "grants": [生效中授权], "drafts": [待发草稿], "sent": [最近 50 封已发出的信], "audit": [最近 50 条，新的在前]}` |
| `wicket gate sent [--limit 200] --json` | 已发出的信，按发出时间新的在前 |
| `wicket gate approve <申请id> [--hours N] --json` | `{"ok": true, "grant": {...}}`，`--hours` 可覆盖申请里的时长 |
| `wicket gate deny <申请id> --json` | `{"ok": true}` |
| `wicket gate grant --agent A --accounts x,y --actions read,mark [--hours 24] [--sender S] [--subject S] [--recipient R] --json` | `{"ok": true, "grant": {...}}`，不经申请直接授权 |
| `wicket gate revoke <授权id> --json` | `{"ok": true}` |
| `wicket gate grants --json` | 全部授权（含过期、撤销），新的在前 |
| `wicket gate send-draft <草稿id> --json` | `{"ok": true, "draft": {...}}`，真的发出去 |
| `wicket gate reject-draft <草稿id> --json` | `{"ok": true}` |
| `wicket gate audit [--limit 200] --json` | 审计数组，新的在前 |
| `wicket gate agents --json` | `{"agents": [本机 Agent], "others": [配置里没探测到、但有授权/申请/调用记录的 Agent 名字]}`，见下 |
| `wicket gate connect --agent <id> --json` | `{"ok": true, "agent": {...}}`，在该 Agent 的配置里加一条 `mail` MCP 服务（`wicket mcp --agent <id>`） |
| `wicket gate disconnect --agent <id> --json` | `{"ok": true, "agent": {...}}`，删掉配置里所有指向 wicket 的 MCP 服务；不动授权 |

### 本机 Agent 探测

`gate agents` 逐个看这些 Agent 的 MCP 配置，找指向 `wicket mcp` 的条目，读出它用的 `--agent` 名字，再和授权、待批申请、审计合并：

| id | 配置文件 | 格式 |
|---|---|---|
| claude-code | `~/.claude.json`（含按项目的 mcpServers） | JSON `mcpServers` |
| claude-desktop | `~/Library/Application Support/Claude/claude_desktop_config.json` | JSON `mcpServers` |
| codex | `~/.codex/config.toml` | TOML `[mcp_servers.mail]` |
| cursor | `~/.cursor/mcp.json` | JSON `mcpServers` |
| gemini | `~/.gemini/settings.json` | JSON `mcpServers` |
| antigravity | `~/.gemini/antigravity/mcp_config.json` | JSON `mcpServers` |
| opencode | `~/.config/opencode/opencode.json` | JSON `mcp`（command 是数组） |
| hermes | `~/.hermes/config.yaml` | YAML `mcp_servers:` |
| alma | `~/.config/alma/mcp.json` | JSON `mcpServers` |
| openclaw | `~/.openclaw/openclaw.json` | JSON `mcp.servers` |
| goose | `~/.config/goose/config.yaml` | YAML `extensions:` |
| kiro | `~/.kiro/settings/mcp.json` | JSON `mcpServers` |
| windsurf | `~/.codeium/windsurf/mcp_config.json` | JSON `mcpServers` |

每个元素：

```json
{"id": "cursor", "label": "Cursor", "installed": true, "connected": true, "agent_names": ["cursor"],
 "config_path": "/Users/me/.cursor/mcp.json",
 "status": "authorized", "grants": [生效中的授权], "pending": [待批申请],
 "last_used": "2026-12-07T15:00:00+08:00", "error": null}
```

`status`：`pending`（有待批申请）> `authorized`（有生效授权）> `connected`（已接入、没授权）> `not_connected`（装了、没接入）> `not_installed`。
`installed` 按应用、命令或配置文件是否存在判断。配置文件读不了时 `error` 有原因，其他 Agent 不受影响。
接入 / 断开前，在配置文件旁边留一份 `<文件名>.bak-wicket-<时间>` 备份，并写一条审计（agent=user，tool=agent.connect / agent.disconnect）。
YAML 不引第三方库，按两格缩进的条目处理，遇到同名 `mail` 条目不覆盖，报错让用户先改名。

## Agent 侧（MCP 工具）

在 Agent 的 MCP 配置里加：

```json
{"mcpServers": {"mail": {"command": "wicket", "args": ["mcp", "--agent", "claude-code"]}}}
```

| 工具 | 需要的授权 | 说明 |
|---|---|---|
| `my_access` | 无 | 看自己现在有哪些授权、哪些申请在等 |
| `request_access` | 无 | 参数 `accounts`、`actions`、`reason`（必填）、`hours`、`sender`、`subject`、`recipient`（收件地址，用于只读发给某个转发地址的信） |
| `list_accounts` | 任一授权 | 只返回授权覆盖的账号 |
| `list_messages` | `read` | 参数 `account`、`limit`；结果按授权的 filter 过滤 |
| `search` | `read` | 参数 `query`、`scope`、`account`、`limit` |
| `read_message` | `read` | 参数 `account`、`uid`；邮件不符合 filter 时拒绝 |
| `get_codes` | `read` | 参数 `account`、`limit` |
| `mark` | `mark` | 参数 `account`、`uid`、`read` |
| `create_draft` | `draft` 或 `send` | 参数 `from`、`to`、`cc`、`subject`、`body`；只有 `draft` 授权时存草稿等用户确认，有该发件账号的 `send` 授权时立即发出（发送失败则草稿留给用户处理）。`body` 可用 Markdown，发出时排成 HTML 邮件并附纯文本 |
| `draft_status` | 无 | 参数 `id`，看草稿是否已被你发送或拒绝 |

Agent 侧走直连 IMAP、Agent Mail 和已接入的飞书 / Lark 账号（`WICKET_CHANNELS=imap,agently,lark`，与桌面端一致），不启动 Apple Mail、不开网页通道。
