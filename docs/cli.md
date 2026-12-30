# 命令行 wicket 参考

README 只放速查；这里是完整说明：安装、命令、读信通道、配置、终端界面、颜色、硬约束和开发。
JSON 输出格式见 [json-contract.md](json-contract.md)，Agent 授权见 [agent-gate.md](agent-gate.md)，身份验证器见 [totp.md](totp.md)，邮件日报与推送见 [digest.md](digest.md)，Agent Mail（agent.qq.com）与 Cloudflare 转发地址见 [agent-mail-and-aliases.md](agent-mail-and-aliases.md)。

## 安装

Wicket.app 里自带 wicket，装了 App 就能用。只想要命令行：

```bash
git clone https://github.com/webkubor/wicket.git ~/dev/devtools/wicket
cd ~/dev/devtools/wicket && ./install.sh
wicket accounts          # 看看装好了没有
```

`install.sh` 装三样：

- `~/.local/bin/wicket`：CLI 本体（软链）；
- `~/.local/bin/wicket-tui`：终端界面（软链）；
- 各 Agent 的 skills 目录里的 `SKILL.md`（软链，见下文「给 Agent 用」）。

依赖：

- Python 3.9+，**只用标准库**，没有第三方依赖；
- macOS（钥匙串用 `security`；读 Apple Mail 用 `osascript`；web 通道需要 `ego-browser`）。

## 命令

```bash
wicket accounts                    # 我有哪些邮箱、每个能做什么
wicket list --limit 3              # 所有账号最近收了什么
wicket search --query GitLab       # 所有账号里搜
wicket codes                      # 所有账号里找验证码（主题中英文关键词都搜；--query 可指定一个词）
wicket replies                     # 我的回信：已发送里的回复类邮件，标出对方回没回、是否 Agent 代发
wicket replies --all               # 全部已发送，不只回信
wicket read --account <邮箱> --id 0  # 读某封正文
wicket stats                       # 各账号收件箱统计
wicket mark --account <邮箱> --id 0 --read   # 标记已读/未读
wicket list --json                 # 机器可读输出（TUI / 桌面端 / Agent 用同一份数据）
wicket send --from <A> --to <T> --subject <S> --body <B> --yes   # 发信（走 SMTP）
```

`--account` **可省略**：省略即遍历所有可读账号，每个账号前打印 `## <账号>（通道）` 分隔，
单个账号失败不打断其他账号。可写邮箱全名、邮箱前缀（`kubor`、`vex`）或 Apple Mail 账户名（`谷歌`）。

所有命令加 `--json` 输出结构化数据，格式见 [json-contract.md](json-contract.md)。

### 发信

发送前设置 `WICKET_SMTP_HOST`（隐式 TLS，默认 465，可用 `WICKET_SMTP_PORT` 修改）。服务器要求认证时，设置 `WICKET_SMTP_USER` 和 `WICKET_SMTP_PASSWORD`。
省略 `--yes` 只预览，不连接服务器。也可将 `WICKET_SEND_BACKEND` 设为一个可执行文件以替代 SMTP；它接收 `--from/--to/--subject/--html-file` 和可选 `--cc`，退出码透传。

## 绑定邮箱

最省事是在 Wicket App 里点「添加邮箱」：选服务商、填地址和密码，先真登录验证，通过才保存。命令行也一样：

```bash
wicket account providers --json                      # 支持哪些邮箱、密码去哪拿
wicket account add --email you@gmail.com             # 回车后粘贴应用专用密码，Ctrl-D 结束
wicket account test --email you@163.com              # 用已存的密码登录一次
wicket account remove --email you@163.com            # 移除，并删掉钥匙串里的密码
```

- 密码从标准输入读，不进命令参数；验证通过后存进 macOS 钥匙串（「钥匙串访问」里搜 Wicket 能看到），配置文件只存引用。
- 旧配置里的 kyvault 引用仍能读；`wicket account migrate --email X` 一键搬进钥匙串。
- Gmail 要「应用专用密码」，163/126 要「客户端授权码」，QQ 要「授权码」，都不是登录密码。

## 三条读信通道

| 通道 | 覆盖账号 | 列信 | 搜信 | 读正文 | 验证码 | 统计 | 标记已读 |
|---|---|---|---|---|---|---|---|
| `imap` | 在 `~/.config/wicket/imap.json` 登记的 Gmail / 163 / 126 / QQ 账号（直连服务器，推荐） | 支持 | 支持 | 支持 | 支持 | 支持 | 支持 |
| `mail` | Apple Mail 已配置的账号 | 支持 | 支持 | 支持 | 支持 | 支持 | 支持 |
| `web` | 只在浏览器登录的账号 | 支持 | 支持 | 支持 | 支持 | 支持 | 支持 |

`wicket accounts` 会标出每个账号走的哪条通道。`WICKET_CHANNELS=imap` 只走 imap 通道。桌面端仅使用 IMAP、Agent Mail 和飞书。命令行默认不启动 Apple Mail，如需使用请显式指定 `WICKET_CHANNELS=mail`。

### imap 通道配置

`~/.config/wicket/imap.json`（权限 600，只存凭据引用，不存明文）：

```json
{"accounts": [
  {"email": "you@gmail.com", "secret": "keychain://wicket/you@gmail.com"},
  {"email": "you@163.com",   "secret": "secret://email/163-auth-code"}
]}
```

- `secret` 是凭据引用，读信时现取：`keychain://wicket/<邮箱>`（钥匙串，默认）或 `secret://...`（kyvault，旧配置兼容）。
- 服务器地址按域名自动选（gmail / 163 / 126 / qq），其他邮箱可加 `host` / `port` / `smtp_host` / `smtp_port`。
- 163/126 登录后自动发 IMAP ID，不会被拦成 Unsafe Login；它们服务器端搜索不可靠，改为在最近 300 封里本地匹配。
- 读信用 `BODY.PEEK`，**不会**把信标成已读；标已读要显式 `mark`。

### web 通道

web 通道走的是**浏览器当前会话**，所以每次读信前会先核对浏览器里实际登录的是哪个邮箱，
和请求的账号不一致就直接报错、不返回任何信（静默读到别人的信箱比报错更坏）。

### 接入新账号

本工具不负责新建邮箱（账号设置必须在网页里点）。新账号接入后：

- **推荐**：在 `imap.json` 登记（App「添加邮箱」或 `wicket account add`），密码存钥匙串，走 imap 通道直连服务器；
- 也可以在 Apple Mail「账户」里加这个邮箱（IMAP），走 mail 通道；
- 只在 Chrome 登录也行，走 web 通道，列信/搜信/读正文/提验证码/统计/标记已读都支持；
- 都不生效时，wicket 会明确报「找不到账号」，不假装支持。

## 终端界面 wicket-tui

不想记命令就直接跑 `wicket-tui`：

```
 wicket · 邮箱管家                                4 个账号 · 3 Gmail
●sample40@gmail ○sample40@163 ○sample39@gmail ○sample57@gmail [Apple Mail]
─────────────────────────────────────────────────────────────────
 邮件(12)    正文
▶ ● In Vegas December 1-3? Join Cloudflare's Region: Earth
    Cloudflare <em@em1.c>   Sat Nov 28 2026
  ● mailcase-deletion_scheduled-89143559 | Project scheduled
    GitLab <notifications@git>   Sat Nov 28 2026
  · 1 new project available to import
    Vercel <notifications@vercel>   Sat Nov 28 2026
─────────────────────────────────────────────────────────────────
 ↑↓/jk 选择  Enter 正文  / 搜索  a 切账号  m 标记已读  r 刷新  q 退出
```

| 键 | 做什么 |
|---|---|
| `↑` `↓` / `j` `k` | 选邮件 |
| `Enter` | 打开正文 |
| `/` | 搜索（回车执行，Esc 取消） |
| `a` / `1`-`9` | 切换账号 |
| `m` | 标记已读 |
| `r` | 刷新 |
| `q` | 退出 |

**TUI 和 CLI 是同一套数据**：界面调用的是 CLI 的 `fetch_messages` / `mark_read`，
所以「界面上看到的」和「命令输出的」永远是同一份。Agent 用 `wicket ... --json` 拿到的也是这份数据。

非交互体检：`wicket-tui --dump` 把界面渲染成纯文本（不开终端也能看布局），带颜色，跟真终端长得一样。

### 颜色

CLI 与 TUI **共用同一套颜色定义**（在 `wicket` 的 `COLOR` 表里），不会出现两处各写一套：

| 颜色 | 含义 |
|---|---|
| 品红 | 标题、账号名 |
| 青色 | 通道名、正文元信息 |
| 黄色 | 未读 |
| 灰色 | 次要信息（日期、计数、快捷键提示） |
| 绿色 | Gmail 账号 |

颜色**只在终端里上色**：管道输出、`NO_COLOR` 环境变量、非 TTY 一律输出纯文本，Agent 读到的必须是干净文本。强制上色用 `WICKET_FORCE_COLOR=1`。

## 身份验证器

```bash
pbpaste | wicket totp add --json     # otpauth:// 链接、Google Authenticator 导出链接，或密钥（要加 --issuer）
wicket totp codes --json
```

密钥存钥匙串（服务名 `wicket-totp`），只从 stdin 读；Agent 的 MCP 入口不提供动态码。完整命令见 [totp.md](totp.md)。

## Agent 授权

Agent 要读写你的邮件，必须经 `wicket mcp --agent <名字>` 这个 MCP 入口，并先拿到你的授权。在 Agent 的 MCP 配置里加：

```json
{"mcpServers": {"mail": {"command": "wicket", "args": ["mcp", "--agent", "claude-code"]}}}
```

也可以用 `wicket gate agents --json` 看本机装了哪些 Agent，`wicket gate connect --agent <id>` 一键写好配置。
这是策略层，不是系统隔离：能跑 shell 的 Agent 仍能直接调 `wicket` 或 `security`（读钥匙串）绕过它。
要真正生效，在 Agent 的权限设置里禁掉这两个命令，只留 MCP。规则、存储和命令契约见 [agent-gate.md](agent-gate.md)。

## 给 Agent 用（skill）

仓库根目录的 `SKILL.md` 是本工具的 Agent 侧说明（触发词、命令表、约束），`install.sh` 会把它软链进
Claude Code / Codex / agents / DSH / magpie / hermes / gemini / antigravity 的 skills 目录。
之后直接用自然语言问即可，例如「邮箱里有验证码吗」「帮我看下有没有 GitHub 的通知」。

## 硬约束（实测，别绕过）

- Apple Mail 通道**读属性逐封懒加载**，约 2–3 秒一封，`--limit` 别开太大。
- `whose` 过滤走服务端索引（毫秒级）——「先筛后读」比全量扫快两个数量级。
- Gmail 网页是 SPA，**只 goto 搜索 URL 不重新渲染**，必须 reload 一次才拿到搜索结果。
- **不做**：星标、移动、删除、改账号设置（Gmail 的 flagged 属性写入实测报类型转换错误）。

## 开发

```bash
python3 -I -m unittest discover -s tests -v
```

桌面端的开发、构建、发版见 [desktop/README.md](../desktop/README.md)。

## 相关文档


## 常驻取信服务（`wicket serve`）

设了 `WICKET_SERVE=1`（桌面端默认设）时，`list` / `search` / `read` / `stats` / `codes` / `mark` / `folders` 转给本机常驻服务处理，结果和直接跑完全一样，只是更快：

- 各邮箱的 IMAP 连接登录一次后留着复用（同一邮箱一次只给一个请求用；网络出错就丢掉重连）。
- 收件箱列表按 UIDVALIDITY + UIDNEXT + 封数判断有没有变：没变只补一次已读状态；8 秒内刚核对过的直接给。
- 读过的信按 UID 缓存在内存里（最多 100 封），不落盘。

服务只听 `~/.config/wicket/run/serve.sock`（目录 700、socket 600），第一条命令自动拉起，闲置 10 分钟退出；脚本或 `WICKET_*` 配置变了，旧服务拒答并退出，下一条命令拉起新的。连不上服务时命令照旧本地跑。
