---
name: wicket
version: "0.14.1"
description: "Connect and use Wicket, the Mac mail app for people and AI agents. Use when a user asks to set up Wicket, check email, fetch login verification codes, search receipts/bills, summarize unread mail, draft replies, or generate a daily mail digest via Wicket's approval-gated MCP server. 触发词：wicket、邮箱、邮件、收件箱、验证码、未读邮件、查邮件、写邮件草稿、邮件日报、接入邮箱。"
license: MIT
platforms: [macos]
homepage: https://wicket.webkubor.online/
---

# Wicket · AI Agent 接入与使用指南

Wicket 是人和 AI Agent 共用的 Mac 邮箱 App：你走大门，AI 走小门。Agent 拿不到邮箱密码，只能经 MCP 提交权限申请，用户在 Wicket 弹出审批框点「批准」后才能读信或写草稿；回复默认只存草稿，等用户在 App 里点「发送」。

---

## 1. 首次接入（装完 Wicket.app 后）

如果当前会话还没有 `mail` MCP 工具（`my_access` / `list_messages` 等），按下面顺序检查并接入：

1. **检查 Wicket.app 与命令行是否已安装**：
   - 命令行路径：`~/.local/bin/wicket` 或 App 内置 `/Applications/Wicket.app/Contents/Resources/cli/wicket`（用 `/usr/bin/python3` 运行）。
   - 如果两者都不存在，请用户先去官网下载并拖进「应用程序」：`https://wicket.webkubor.online/#install`（macOS 11+ Apple Silicon；首次打开右键「打开」）。
2. **一键完成 Skill + MCP 接入**（推荐，改配置前自动留 `.bak-wicket` 备份）：
   ```bash
   curl -fsSL https://wicket.webkubor.online/install-agent.sh | bash
   ```
   或直接引导用户打开 Wicket → 左侧「**Agent 授权**」→ 找到当前 Agent 点「**接入**」。
   若用户只需为某一个 Agent 接入 MCP，也可以在终端执行：
   ```bash
   wicket gate agents --json
   wicket gate connect --agent <agent-id>
   ```
   内置支持的 `<agent-id>`：`claude-code`、`claude-desktop`、`codex`、`cursor`、`gemini`、`antigravity`、`opencode`、`hermes`、`alma`、`openclaw`、`goose`、`kiro`、`windsurf`、`zcode`、`dsh`。
3. **重载 MCP**：新写入 MCP 配置后，提示用户重启或重载当前 Agent 会话，让 `mail` MCP 工具生效。
4. **安全提醒（可选但推荐）**：小门是策略层，如需更严格隔离，建议用户在 Agent 权限配置中禁止直接执行 `wicket` 和 `security` shell 命令，只保留 MCP 通道。

---

## 2. 经 MCP 读写邮件的标准流程

**硬规则**：一旦接通 Wicket MCP，读信、搜信、查验证码、写草稿一律通过 MCP 工具完成，不要直接跑 shell 绕过小门，也不要向用户索要邮箱密码或两步验证密钥。

1. **先查权限**：调用 `my_access`，确认当前已有授权和待批申请。
2. **按最小范围申请**：如果没有所需权限，调用 `request_access`：
   - `accounts`：需要的邮箱地址列表（全部时填 `["*"]`）
   - `actions`：按需申请最小集合：`read`（读邮件）、`mark`（标已读/未读）、`draft`（写草稿，需用户点发送）；仅当用户明确要求自动发信时才申请 `send`
   - `reason`：用一句大白话写清本次为什么申请（会直接显示在用户的审批弹窗里）
   - `hours`：建议给最短够用时长（如临时拿验证码填 `1`，日常整理填 `24`）
   - 能缩小就缩小：优先填 `sender`（发件人关键词）、`recipient`（收件/转发地址）或 `subject`（主题关键词）
   - 提交后告知用户：「已在 Wicket 发起授权申请，请在 Mac 上弹出的审批框点『批准』后告诉我继续。」
3. **批准后执行**：
   - `list_accounts`：查看已获授权的邮箱账号
   - `get_codes`：提取最近邮件中的登录验证码
   - `list_messages`：列出最近邮件（按时间倒序）
   - `search`：跨账号按发件人、主题或正文搜索
   - `read_message`：读取单封邮件正文（不会自动标已读）
   - `mark`：标记已读或未读（需 `mark` 授权）
   - `create_draft`：起草回复或新邮件（支持 Markdown，发送时自动排成 HTML + 纯文本；仅 `draft` 授权时存为草稿等用户确认发送）
   - `draft_status`：查看草稿是否已发送或被拒绝
   - `digest_material` / `submit_digest`：拉取邮件日报素材并提交 Markdown 日报（配合 MCP Prompt `daily_digest`）

---

## 3. 常见任务怎么开始

| 用户说 | Agent 应该怎么做 |
|---|---|
| 「帮我找刚才的登录验证码」 | 调 `my_access` → 无 `read` 权限则调 `request_access`（`actions: ["read"]`, `hours: 1`, 尽量带 `sender`）→ 批准后调 `get_codes` 返回验证码 |
| 「今天有哪些需要回复的邮件？帮我写好草稿」 | 申请 `["read", "draft"]` → `list_messages` 筛选重点邮件 → `read_message` 看上下文 → `create_draft` 逐封起草，提醒用户在 Wicket「Agent 授权」里核对并点击发送 |
| 「帮我搜一下上个月 Cloudflare 的账单」 | 申请 `["read"]`（`sender: "cloudflare"`）→ `search` → 汇总金额、日期和邮件主题 |
| 「生成今天的邮件日报」 | 使用 `daily_digest` prompt 或 `digest_material` → 总结重点与待办 → `submit_digest` |
