<div align="center">

<a href="https://wicket.webkubor.online/"><img src="docs/assets/banner.png" width="860" alt="Wicket：你和你的 Agent 共用一个邮箱"></a>

# Wicket

[![CI](https://github.com/webkubor/wicket/actions/workflows/ci.yml/badge.svg)](https://github.com/webkubor/wicket/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-111111.svg)](LICENSE)
[![macOS 11+ Apple Silicon](https://img.shields.io/badge/macOS-11%2B%20Apple%20Silicon-111111.svg)](https://wicket.webkubor.online/#install)
[![Agent MCP + Skill](https://img.shields.io/badge/Agent-MCP%20%2B%20Skill-111111.svg)](https://wicket.webkubor.online/#agent)

**Wicket 免费开源。多个邮箱混在一起难找，直接把邮箱交给 AI 又不放心。它把邮箱放进一个 Mac 收件箱；你可以只批准 Claude Code 或 Codex 读取指定范围的邮件、起草回复，再由你检查并点发送。**

[下载 Mac 版](https://wicket.webkubor.online/#install) · [看交互演示](https://wicket.webkubor.online/#film) · [快速开始](#快速开始) · [Android 预览版](android/README.md) · [English](README.en.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/inbox-dark.png">
  <img src="docs/assets/inbox-light.png" alt="Wicket 主界面：左边两个 Gmail 和一个 163，中间是全部收件箱，验证码直接显示在列表上，右边在读一封 GitHub 登录验证码邮件">
</picture>

## 多个邮箱放在一起

支持 Gmail、QQ、163、126，也可以通过官方命令行[接入飞书或 Lark](docs/lark-mail.md)。在「全部收件箱」搜索邮件，点列表里的验证码即可复制。收信、搜索和复制验证码不需要接入 AI。

## 只批准 AI 处理指定邮件

例如，客服邮件和私人邮件进了同一个邮箱。接入 Claude Code 或 Codex 后，可以这样说：

> 请申请 1 小时的读信和写草稿权限，只看测试邮箱里收件地址包含 `support@example.org` 的来信。概括最新一封的问题，写一封回复给我看。不要申请直接发信。

把示例地址换成自己的地址。Agent 通过 MCP（调用 Wicket 工具的协议）提交申请。批准前，核对弹窗里实际申请的账号、操作、筛选条件和时长。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/gate-dialog-dark.png">
  <img src="docs/assets/gate-dialog-light.png" alt="审批框：vex 想读邮件、写草稿，涉及一个 163 邮箱，只看发到 support@ 地址的信，理由是先把回复写成草稿等你确认，时长 24 小时；下面写着「写草稿不等于发信」，按钮是「稍后处理」「拒绝」「批准」">
</picture>

- **读信**。授权有效期内，符合条件的读取无需逐封批准。发件人、收件地址和主题按「包含」匹配。
- **写草稿**。只给写草稿权限时，回复会等你确认发送。也要检查已有授权。如果该 Agent 已获得这个发件账号的**直接发信**权限，创建草稿就会立即发出。
- **查记录、撤销授权**。在「Agent 授权」里查看哪些权限仍然生效，随时撤销。审计日志也会记录被拒绝的调用。

这些限制只管 Wicket 的 MCP 工具。能自由执行终端命令的 Agent 可以绕过限制。建议只给它 MCP 入口。交给 Agent 的邮件内容可能会传给它使用的模型服务。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/gate-dark.png">
  <img src="docs/assets/gate-light.png" alt="Agent 授权页：Claude Code 已授权只读 github.com 的邮件，Hermes、my-bot、vex 标着「待你批准」，Cursor 等还没接入">
</picture>

[接入 Agent](#接入-agent3-步) · [授权规则和存储位置](docs/agent-gate.md)

## 其他功能

| 功能 | 怎么用 |
| --- | --- |
| 快速查看附件 | 点文件名预览 PDF、图片、Word 或 Excel 文件，不用先存到下载目录。 |
| [本机通讯录](docs/contacts.md) | 从来信保存联系人，写信时输入姓名就能选对方的不同邮箱。 |
| Markdown 排版 | 写完先看预览，发出时附带纯文本版本。 |
| [两步验证](docs/totp.md) | 动态码和邮件验证码放在一起，密钥保存在 macOS 钥匙串。 |
| 截图打码 | 按 <kbd>⇧⌘H</kbd> 模糊账号和验证码，分享前再检查一次截图。 |

<table>
<tr>
<td width="50%"><img src="docs/assets/codes-light.png" alt="验证码视图：GitHub、支付宝、Cloudflare 的验证码各带复制按钮"></td>
<td width="50%"><img src="docs/assets/totp-light.png" alt="身份验证器：GitHub、Google、Cloudflare、AWS 的动态码和倒计时"></td>
</tr>
</table>

## 快速开始

**下载 App（推荐）**

1. 到 [官网下载页](https://wicket.webkubor.online/#install) 下载 `Wicket_0.20.0_aarch64.app.tar.gz`（Apple Silicon，macOS 11+）。
2. 双击解压，把 Wicket.app 拖进「应用程序」。
3. 第一次打开：Finder 里右键 Wicket.app →「打开」→ 再点「打开」。

> Wicket 还没经过 Apple 公证，所以 macOS 第一次会拦一下。也可以去「系统设置 → 隐私与安全性」点「仍要打开」。之后正常双击，App 内更新会先验签再安装。Intel Mac 需要[从源码构建](desktop/README.md#构建-app)。

App 里自带命令行 `wicket`，下载就能用。添加邮箱时要的不是登录密码：Gmail 要「应用专用密码」，163/126 要「客户端授权码」，QQ 要「授权码」。

**装完 App 后一键接上本机 AI Agent（自动装 Skill + 写 MCP 配置）**

```bash
curl -fsSL https://wicket.webkubor.online/install-agent.sh | bash
```

**只要命令行**（Python 3.9+，零第三方依赖）

```bash
git clone https://github.com/webkubor/wicket.git && cd wicket && ./install.sh
```

## 接入 Agent：3 步

1. **接入**：打开 Wicket 的「Agent 授权」，在本机 Agent 列表里点「接入」。想手动配，在 Agent 的 MCP 配置里加：
   ```json
   {"mcpServers": {"mail": {"command": "wicket", "args": ["mcp", "--agent", "claude-code"]}}}
   ```
2. **限制入口**。只给这个 Agent 接入 MCP，避免同时开放任意终端命令和钥匙串访问。
3. **试一次**。使用上面的示例，只批准读信和写草稿。在「Agent 授权」里检查回复，试完撤销权限。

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

## 常见问题与排查

- **macOS 提示「无法打开」或「无法验证开发者」**：Wicket 尚未经过 Apple 公证，首次打开请在 Finder 中右键 `Wicket.app` →「打开」→ 再点「打开」，或到「系统设置 → 隐私与安全性」点「仍要打开」。
- **添加邮箱报认证失败**：不要填网页登录密码。Gmail 需「应用专用密码」、163/126 需「客户端授权码」、QQ 需「授权码」，在对应邮箱网页端开启 IMAP 后生成即可。
- **不想让 Agent 绕过 MCP 门禁**：在 Claude Code / Codex 等工具的权限配置中禁掉 `wicket` 与 `security` 终端命令，仅保留 MCP 入口。
- **兼容性**：仅支持 macOS 11+（官网预编译包为 Apple Silicon）；暂不支持 Outlook、Hotmail 和 Exchange。

更多文档与 API / 配置参考：[命令参考](docs/cli.md) · [JSON 契约](docs/json-contract.md) · [授权规则](docs/agent-gate.md) · [官网完整 FAQ](https://wicket.webkubor.online/#faq) · [更新日志](CHANGELOG.md) · [报告安全问题](SECURITY.md)

## 参与

- 跑测试：`python3 -I -m unittest discover -s tests -v`
- 桌面端开发（浏览器里用假数据就能看界面）：[desktop/README.md](desktop/README.md)
- 官网在 `site/`，设计说明见 [site/DESIGN.md](site/DESIGN.md)

欢迎提 issue 和 PR，怎么反馈、怎么提代码见 [CONTRIBUTING.md](CONTRIBUTING.md)。App 侧栏左下角也能直接去 GitHub 点 Star、开 issue。

## 隐私与开源

Wicket 创立之初就是为了保护隐私而设计的：邮箱密码和两步验证密钥只存本机 macOS 钥匙串，直连邮箱服务器，没有云端中转，也不做私有反馈接口。桌面端只统计匿名活跃设备数，不含邮件、账号和设备编号，可在设置里关闭（也支持 `DO_NOT_TRACK=1`）；接收服务仍会看到网络请求的来源 IP，但不保存；命令行、MCP 服务和后台收信均不上报。全部桌面端和命令行源码以 [MIT 协议](LICENSE) 公开在 GitHub，每一行都可以自己核查。

- **提功能 / 报 Bug**：直接开 [GitHub Issue](https://github.com/webkubor/wicket/issues)
- **支持项目**：觉得好用欢迎点个 Star，让更多在意隐私的人看到它、放心用

<details>
<summary>请作者喝杯咖啡（微信 / 支付宝）</summary>
<br>
<table>
  <tr>
    <td align="center"><img src="site/assets/sponsor/wechat.png" width="200" alt="微信赞赏码"><br><sub>微信扫一扫</sub></td>
    <td align="center"><img src="site/assets/sponsor/alipay.png" width="200" alt="支付宝赞赏码"><br><sub>支付宝扫一扫</sub></td>
  </tr>
</table>
</details>

## License

[MIT](LICENSE)

---

<div align="center">

觉得有用，给个 Star，让更多人找到这扇小门。<br>
新版本和幕后会发在 X：[@doctorDacker](https://x.com/doctorDacker)

</div>
