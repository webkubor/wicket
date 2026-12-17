# 邮件日报与推送（wicket digest）

每天把各邮箱的新邮件总结成一份日报，推到飞书群或企业微信群；重点邮件到达时也可以立刻提醒。
总结可以由 Wicket 内置规则生成，也可以交给已接入的本机 Agent（Claude Code、Codex 等）按「总结 skill」来写。

## 三块配置

| 配置 | 说什么 | 存在哪 |
|---|---|---|
| 重点（focus） | 哪些发件人、哪些关键词算重点；哪些发件人不进日报 | `~/.config/wicket/digest.json` |
| 触发（triggers） | 每天几点出日报；重点新邮件要不要立刻提醒；每种触发要不要推送 | 同上 |
| 推送（push + channels） | 总开关；飞书 / 企业微信群机器人 | 渠道名称在 `digest.json`；**webhook 地址和签名密钥在钥匙串**（服务名 `wicket-push`，账户名 = 渠道 id） |

环境变量 `WICKET_DIGEST_DIR` 可以把 `digest.json`、历史和日报文件挪到别的目录（测试用）。

### digest.json

```json
{
  "version": 1,
  "accounts": ["*"],
  "window_hours": 24,
  "per_account": 60,
  "focus": {
    "vip_senders": ["boss@example.com"],
    "keywords": ["发票", "合同", "付款", "截止", "面试", "invoice", "deadline"],
    "mute_senders": []
  },
  "summarizer": {"mode": "builtin", "agent": "claude-code", "command": "", "timeout": 180},
  "triggers": {
    "daily":       {"enabled": false, "time": "09:00", "weekdays": [1, 2, 3, 4, 5, 6, 7], "push": true},
    "new_mail":    {"enabled": false, "push": true},
    "agent_submit":{"enabled": true,  "push": true}
  },
  "push": {"enabled": false},
  "channels": [
    {"id": "c_3f9a1c", "type": "feishu", "name": "日报群", "enabled": true, "signed": true}
  ]
}
```

- `accounts`：哪些邮箱进日报，`["*"]` = 全部。
- `window_hours`：日报看最近多少小时的邮件；`per_account`：每个账号最多取多少封。
- `focus.vip_senders` / `keywords`：发件人或主题含这些词就算重点（不区分大小写，包含匹配）；`mute_senders`：这些发件人不进日报。
- `summarizer.mode`：`builtin` = 内置规则；`agent` = 交给本机 Agent（`agent` 取 `claude-code` / `codex` / `custom`，`custom` 时用 `command`）。Agent 失败或超时自动退回内置规则，并在结果里写明原因。
- `triggers.daily`：每天 `time` 出日报，`weekdays` 1=周一 … 7=周日。
- `triggers.new_mail`：后台每 5 分钟看一次，**重点**新邮件到达就推一条提醒（普通邮件不提醒）。
- `triggers.agent_submit`：Agent 经 MCP 交上来的日报要不要推。
- 每个触发的 `push` 和总开关 `push.enabled` 同时为 true 才会推送；否则只生成、存档。

验证码邮件不进推送内容：主题像验证码的邮件只计数，不列主题。

## 命令

都带 `--json`；成功 exit 0，失败 exit 2 且 stderr 一行 `错误: ...`。

### config

`wicket digest config --json` →

```json
{"config": { ...digest.json... },
 "schedule": {"installed": true, "loaded": true, "plist": "~/Library/LaunchAgents/dev.wicket.digest.plist"},
 "skill": {"source": "default", "path": "...", "custom_path": "~/.config/wicket/digest-skill.md"},
 "agents": [{"id": "claude-code", "label": "Claude Code", "available": true}, {"id": "codex", ...}],
 "last_run": { ...同 history 一条... } }
```

### set

`wicket digest set --json`，stdin 是要改的部分（按层合并，`channels` 不能在这里改）：

```json
{"triggers": {"daily": {"enabled": true, "time": "08:30"}}, "push": {"enabled": true}}
```

→ `{"ok": true, "config": {...}}`。字段类型不对时报错，不写盘。

### channel-add / channel-update / channel-remove / channel-test

- `wicket digest channel-add --json --type feishu|wecom --name 日报群`，stdin `{"url": "...", "secret": "..."}`（`secret` 可选，飞书开了「签名校验」才要）。
  - 飞书地址必须是 `https://open.feishu.cn/open-apis/bot/v2/hook/...` 或 `https://open.larksuite.com/open-apis/bot/v2/hook/...`；
  - 企业微信地址必须是 `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...`。
  - → `{"ok": true, "channel": {"id": "c_…", "type": "feishu", "name": "日报群", "enabled": true, "signed": true}}`
- `wicket digest channel-update --json --id ID [--name N] [--enabled true|false]`，stdin 可选给新的 `{"url","secret"}`。
- `wicket digest channel-remove --json --id ID` → 同时删钥匙串里那一条。
- `wicket digest channel-test --json --id ID` → 推一条测试消息，`{"ok": true, "channel": "...", "detail": "..."}`；失败 exit 2，错误里带平台返回的说明。

地址和密钥只从 stdin 读，不进命令参数，也不会出现在任何输出里。

### preview / run

- `wicket digest preview --json [--hours N]` → 生成一份日报但不推送、不存档：

```json
{"digest": {"title": "邮件日报 · 12月8日 周一", "markdown": "...", "generated_by": "builtin",
            "generated_at": "2026-12-08T09:00:00+08:00", "window_hours": 24,
            "stats": {"total": 42, "focus": 3, "accounts": 2, "codes": 4, "muted": 5},
            "note": ""}}
```

- `wicket digest run --json [--trigger manual|daily] [--no-push]` → 生成、存档，按配置推送：

```json
{"ok": true, "digest": {...}, "pushed": [{"channel": "c_…", "name": "日报群", "ok": true, "detail": ""}],
 "push_skipped": "推送总开关没开"}
```

`pushed` 为空时 `push_skipped` 说明原因。日报文件存在 `<digest 目录>/reports/YYYY-MM-DD-HHMMSS.md`，每次一份（旧版本按天存的 `YYYY-MM-DD.md` 照样能读）。

`wicket digest report --json --file reports/2026-12-08-090000.md` → `{"file", "title", "markdown"}`：读一份存档的日报正文。`--file` 只认 history 里给的 `reports/…md`，别的路径直接报错。

### history

`wicket digest history --json [--limit 20]` → 新的在前：

```json
[{"at": "...", "trigger": "daily", "title": "...", "generated_by": "builtin", "note": "",
  "stats": {...}, "pushed": [...], "file": "reports/2026-12-08-090000.md"}]
```

### skill / skill-set / skill-reset

- `wicket digest skill --json` → `{"source": "default|custom", "markdown": "..."}`：当前生效的总结 skill。
- `wicket digest skill-set --json`，stdin 是新的 skill 正文（Markdown，≤ 32 KB）→ 存为自定义版本。
- `wicket digest skill-reset --json` → 删掉自定义版本，回到默认版。

默认版就是仓库里的 [`skills/mail-digest/SKILL.md`](../skills/mail-digest/SKILL.md)。

### schedule

`wicket digest schedule --json --on|--off` → 装 / 卸 launchd 任务 `dev.wicket.digest`（每 5 分钟跑一次 `wicket digest tick`）。
打开任一触发时界面应顺手 `--on`；全部关掉时 `--off`。

### tick（launchd 用）

`wicket digest tick --json`：到点没出过日报就出一份；开了新邮件提醒就看有没有新的重点邮件。第一次运行只记下现有邮件，不提醒。

### material / submit（Agent 用）

- `wicket digest material --json [--hours N] [--account A]` → 总结用的材料：

```json
{"window_hours": 24, "generated_at": "...", "focus": {...},
 "messages": [{"account": "a@x.com", "uid": "123", "sender": "...", "subject": "...", "date": "...",
               "snippet": "前 200 字", "focus": ["发票"], "kind": "focus|code|normal"}],
 "errors": [{"account": "...", "error": "..."}]}
```

验证码类邮件的 `subject`、`snippet` 置空，只留 `kind: "code"`。

- `wicket digest submit --json --agent NAME [--title T]`，stdin 是日报 Markdown → 存档，`triggers.agent_submit` 允许时推送。返回同 `run`。

## Agent 侧（MCP）

`wicket mcp --agent X` 多出两个工具和一个 prompt：

| 名字 | 类型 | 说明 |
|---|---|---|
| `digest_material` | 工具 | 拿日报材料，需要 `read` 授权，只返回授权范围内的账号和邮件 |
| `submit_digest` | 工具 | 交日报，需要 `read` 授权；按用户的推送设置决定推不推 |
| `daily_digest` | prompt | 当前生效的总结 skill 正文 |

Agent 拿不到 webhook 地址，也改不了推送设置。

## 推送格式

- **飞书**：交互卡片（标题 + markdown 正文）。开了签名校验时按飞书规则带 `timestamp` + `sign`（HMAC-SHA256，key = `timestamp\n密钥`，对空串签名再 base64）。返回 `code != 0` 视为失败。
- **企业微信**：`msgtype: markdown`，正文超过 4000 字节截断并注明。返回 `errcode != 0` 视为失败。
