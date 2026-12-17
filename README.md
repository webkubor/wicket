<div align="center">

<a href="https://wicket.webkubor.online/"><img src="docs/assets/banner.png" width="860" alt="Wicket：你和你的 Agent 共用一个邮箱"></a>

# Wicket

**人和 AI Agent 都能用的 Mac 邮箱。你在 App 里收所有邮箱的信、一键拿验证码；Claude Code、Codex 经 MCP 读信、写草稿，每次都要你批准。开源免费。**

[![Release](https://img.shields.io/badge/download-macOS-1b1b1b)](https://wicket.webkubor.online/#install)
[![License: MIT](https://img.shields.io/badge/license-MIT-1b1b1b)](./LICENSE)
[![Platform](https://img.shields.io/badge/platform-macOS%2011%2B%20·%20Apple%20Silicon-1b1b1b?logo=apple&logoColor=white)](https://wicket.webkubor.online/#install)

[官网](https://wicket.webkubor.online/) · [看 46 秒产品短片](https://wicket.webkubor.online/#film) · [下载](https://wicket.webkubor.online/#install) · [English](README.en.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/inbox-dark.png">
  <img src="docs/assets/inbox-light.png" alt="Wicket 主界面：左边两个 Gmail 和一个 163，中间是全部收件箱，验证码直接显示在列表上，右边在读一封 GitHub 登录验证码邮件">
</picture>

## Agent 读你的邮件，每次都要你点头

想让 Claude Code、Codex 帮你找验证码、回用户来信，又不想把邮箱密码交出去？在 Wicket 里，Agent 拿不到密码，只能经 MCP 来申请。每次申请都会弹出这个框：

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/gate-dialog-dark.png">
  <img src="docs/assets/gate-dialog-light.png" alt="审批框：vex 想读邮件、写草稿，涉及一个 163 邮箱，只看发到 support@ 地址的信，理由是先把回复写成草稿等你确认，时长 24 小时；下面写着「写草稿不等于发信」，按钮是「稍后处理」「拒绝」「批准」">
</picture>

- **谁、要什么、为什么**：框里写明是哪个 Agent，要读邮件还是写草稿，理由是什么。
- **只给它要的那一块**：限定账号，还能限定发件人、主题或收件地址。比如只看发到 support@example.org 的信，其他邮件它看不到。
- **到点就收回**：时长由你定，可以改短；过期或你点「撤销」立刻失效。
- **只能写草稿，发信要你点**：Agent 写的每封信都先放进「Agent 授权」，你看过点「发送」才会发出。
- **全程有记录**：每次读、标记、写草稿都写进审计日志。

批过的、还在等你批的，都在「Agent 授权」页。每个 Agent 一行：能读哪个邮箱、什么范围、还剩多久，随时可以撤销。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/gate-dark.png">
  <img src="docs/assets/gate-light.png" alt="Agent 授权页：Claude Code 已授权只读 github.com 的邮件，Hermes、my-bot、vex 标着「待你批准」，Cursor 等还没接入">
</picture>

怎么接入见下面的[接入 Agent：3 步](#接入-agent3-步)。

## 为什么做它

我有好几个邮箱，Gmail、163 都有。工作号在 Apple Mail，Gmail 开在 Chrome 标签页，163 在网易邮箱大师。想知道今天谁找过我，得挨个点一遍。

最烦的是验证码。登录页在倒计时，我在三个收件箱之间来回翻，找到了还得手动选中那 6 位数字。

后来我开始让 Claude Code 帮我干活。让它看信、找验证码确实省事，可我不想把邮箱密码直接交给它：它能读到我的账单和私信，还能替我把信发出去。

所以我做了 Wicket：一个我自己用、也让 Agent 用的邮箱。名字的意思是大门上开的那扇小门：**我走大门，Agent 走小门，开不开由我。**

## 它能做什么

<table>
<tr><td width="56"><img src="docs/assets/icons/inbox.svg" width="40" alt=""></td><td><b>所有邮箱，一个收件箱</b><br>多个 Gmail、163、126、QQ 放进一个窗口。「全部收件箱」一次看完，搜索一次搜遍。IMAP 直连邮箱服务器，邮件不经过任何第三方。</td></tr>
<tr><td><img src="docs/assets/icons/code.svg" width="40" alt=""></td><td><b>验证码一键复制</b><br>Wicket 从邮件里认出验证码，直接摆在列表上，点一下复制。「验证码」视图把各账号最近的验证码放在一起。</td></tr>
<tr><td><img src="docs/assets/icons/totp.svg" width="40" alt=""></td><td><b>内置两步验证身份验证器</b><br>6 位动态码和邮件验证码在一个地方拿。扫码、粘贴或拖入二维码图片添加，能从 Google Authenticator 一次迁移多个。</td></tr>
<tr><td><img src="docs/assets/icons/wicket.svg" width="40" alt=""></td><td><b>AI Agent 走小门</b><br>Claude Code、Codex、Cursor 等 Agent 经 MCP 读写邮件，必须先申请、你批准；只能写草稿，发信要你点；每一步写进审计日志。Wicket 能找到本机装了哪些 Agent，一键接入。</td></tr>
<tr><td><img src="docs/assets/icons/inbox.svg" width="40" alt=""></td><td><b>正文写 Markdown，发出去是排好版的邮件</b><br>标题、加粗、列表、链接、引用、表格照常写，发出时排成 HTML 邮件，另附一份纯文本给只认纯文本的邮箱。Agent 写的草稿也一样。（下个版本）</td></tr>
<tr><td><img src="docs/assets/icons/inbox.svg" width="40" alt=""></td><td><b>通讯录</b><br>一个人存好几个邮箱，再记手机号、微信号。写信输名字联想邮箱，收件人存没存过一眼看到；读信时一键存发件人。只存在本机。（下个版本）</td></tr>
<tr><td><img src="docs/assets/icons/redact.svg" width="40" alt=""></td><td><b>一键打码</b><br>截图分享前点一下 <kbd>⇧⌘H</kbd>，账号邮箱和验证码自动模糊，发群、提 issue 不用再手动涂。</td></tr>
<tr><td><img src="docs/assets/icons/keychain.svg" width="40" alt=""></td><td><b>密码存 macOS 钥匙串</b><br>邮箱密码和两步验证密钥都在钥匙串里，配置文件只存引用。没有账号，没有 Wicket 服务器。</td></tr>
<tr><td><img src="docs/assets/icons/palette.svg" width="40" alt=""></td><td><b>15 套莫兰迪配色</b><br>来自 Bloom 色板，深浅色都有。侧栏毛玻璃、触控板横滑、<kbd>⌘K</kbd> 命令面板。</td></tr>
<tr><td><img src="docs/assets/icons/terminal.svg" width="40" alt=""></td><td><b>命令行也能用</b><br>App 自带命令行 <code>wicket</code>，只用 Python 标准库。列信、搜信、读正文、提验证码，加 <code>--json</code> 给脚本和 Agent 用。</td></tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/assets/codes-light.png" alt="验证码视图：GitHub、支付宝、Cloudflare 的验证码各带复制按钮"></td>
<td width="50%"><img src="docs/assets/totp-light.png" alt="身份验证器：GitHub、Google、Cloudflare、AWS 的动态码和倒计时"></td>
</tr>
</table>

## 安装

**下载 App（推荐）**

1. 到 [官网下载页](https://wicket.webkubor.online/#install) 下载 `Wicket_0.14.1_aarch64.app.tar.gz`（Apple Silicon，macOS 11+）。
2. 双击解压，把 Wicket.app 拖进「应用程序」。
3. 第一次打开：Finder 里右键 Wicket.app →「打开」→ 再点「打开」。

> Wicket 还没经过 Apple 公证，所以 macOS 第一次会拦一下。也可以去「系统设置 → 隐私与安全性」点「仍要打开」。之后正常双击，App 内更新会先验签再安装。Intel Mac 需要[从源码构建](desktop/README.md#构建-app)。

App 里自带命令行 `wicket`，下载就能用。添加邮箱时要的不是登录密码：Gmail 要「应用专用密码」，163/126 要「客户端授权码」，QQ 要「授权码」。

**只要命令行**（Python 3.9+，零第三方依赖）

```bash
git clone https://github.com/webkubor/wicket.git && cd wicket && ./install.sh
```

## 接入 Agent：3 步

1. **接入**：打开 Wicket 的「Agent 授权」，在本机 Agent 列表里点「接入」。想手动配，在 Agent 的 MCP 配置里加：
   ```json
   {"mcpServers": {"mail": {"command": "wicket", "args": ["mcp", "--agent", "claude-code"]}}}
   ```
2. **关后门**：在 Agent 的权限设置里禁掉 `wicket` 和 `security` 这两个 shell 命令，只留 MCP。小门是策略层，不是系统隔离；不关的话，能跑 shell 的 Agent 可以绕过它。
3. **批准**：让 Agent 干活。它会来申请，Wicket 弹出上面那个审批框，你选账号、范围和时长；它写的草稿，你看过再点发送。

规则和存储细节见 [docs/agent-gate.md](docs/agent-gate.md)。

## 命令行速查

默认不启动系统「邮件」。如需查询 Apple Mail 中的账号，运行 `WICKET_CHANNELS=mail wicket accounts`。可用逗号组合通道，例如 `WICKET_CHANNELS=imap,mail wicket list`。

```bash
wicket accounts                      # 我有哪些邮箱
wicket list --limit 3                # 所有账号最近的信（省略 --account 就是全部）
wicket search --query GitHub         # 跨账号搜索
wicket codes                         # 所有账号里找验证码
wicket read --account <邮箱> --id 0  # 读正文
wicket totp codes                    # 两步验证动态码
wicket digest preview                # 邮件日报预览（可定时推到飞书 / 企业微信）
wicket alias list                    # Cloudflare 转发地址（list / search 加 --alias 按地址筛）
wicket list --json                   # 结构化输出，给脚本和 Agent
wicket-tui                           # 终端界面
```

完整命令、读信通道、配置文件和硬约束见 [docs/cli.md](docs/cli.md)，JSON 格式见 [docs/json-contract.md](docs/json-contract.md)，身份验证器见 [docs/totp.md](docs/totp.md)，邮件日报与飞书 / 企业微信推送见 [docs/digest.md](docs/digest.md)，Agent Mail 与 Cloudflare 转发地址见 [docs/agent-mail-and-aliases.md](docs/agent-mail-and-aliases.md)。

## 常见问题

支持哪些邮箱、能不能用 Outlook、Windows 能不能装、密码存在哪，都在[官网问答](https://wicket.webkubor.online/#faq)。

## 路线图

- [x] 多邮箱统一收件箱、验证码一键复制
- [x] Agent 授权（MCP）、本机 Agent 一键接入
- [x] 身份验证器（0.6.0）
- [x] 邮件日报，推到飞书 / 企业微信（0.7.0）
- [x] Agent Mail、Cloudflare 转发地址、验证器图标（0.8.0）
- [x] 一键打码：截图分享前自动模糊账号和验证码
- [x] 毛玻璃、触控板横滑、<kbd>⌘K</kbd> 命令面板

想要别的，[开个 issue](https://github.com/webkubor/wicket/issues) 告诉我。

## 参与

- 跑测试：`python3 -I -m unittest discover -s tests -v`
- 桌面端开发（浏览器里用假数据就能看界面）：[desktop/README.md](desktop/README.md)
- 官网在 `site/`，设计说明见 [site/DESIGN.md](site/DESIGN.md)

欢迎提 issue 和 PR，怎么反馈、怎么提代码见 [CONTRIBUTING.md](CONTRIBUTING.md)。App 侧栏左下角也能直接去 GitHub 点 Star、开 issue。

## License

[MIT](LICENSE)

---

<div align="center">

觉得有用，给个 Star，让更多人找到这扇小门。<br>
新版本和幕后会发在 X：[@doctorDacker](https://x.com/doctorDacker)

</div>
