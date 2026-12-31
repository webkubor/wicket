<div align="center">

<a href="https://wicket.webkubor.online/en/"><img src="docs/assets/banner-en.png" width="860" alt="Wicket: the Mac mail app for you and your agents"></a>

# Wicket

[![CI](https://github.com/webkubor/wicket/actions/workflows/ci.yml/badge.svg)](https://github.com/webkubor/wicket/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-111111.svg)](LICENSE)
[![macOS 11+ Apple Silicon](https://img.shields.io/badge/macOS-11%2B%20Apple%20Silicon-111111.svg)](https://wicket.webkubor.online/en/#install)
[![Agent MCP + Skill](https://img.shields.io/badge/Agent-MCP%20%2B%20Skill-111111.svg)](https://wicket.webkubor.online/en/#agent)

**Mail across accounts is hard to keep track of, and giving an AI full inbox access is a lot to ask. Wicket brings your accounts into one Mac inbox. You can let Claude Code or Codex read only mail within a scope you approve and draft a reply for you to review and send.**

[Download for Apple Silicon](https://wicket.webkubor.online/en/#install) · [Interactive demo](https://wicket.webkubor.online/en/#film) · [Quick Start](#quick-start) · [中文](README.md)

Free and open source · [MIT](LICENSE) · macOS 11+ · Chinese interface

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/inbox-dark.png">
  <img src="docs/assets/inbox-light.png" alt="Wicket's main window: two Gmail accounts and a 163 account on the left, All Inboxes in the middle with verification codes shown in the list, a GitHub sign-in code email open on the right">
</picture>

## Keep your inboxes together

Add Gmail, QQ, 163 or 126, or [connect Feishu or Lark](docs/lark-mail.md) with the official CLI. Search across accounts and click a sign-in code in the list to copy it. No AI setup is needed for mail, search or copying codes.

## Approve an agent for specific mail

Connect your agent over MCP, the protocol it uses to call Wicket tools. For example, if support and personal mail share an inbox, start with a test mailbox and a request like this:

> Request one hour of read and draft access to my test inbox. Filter incoming mail by recipient `support@example.org`. Summarize the latest request and draft a reply for review. Do not request direct sending.

Replace the address with your own. Check the actual permissions in the approval dialog before accepting.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/gate-dialog-dark.png">
  <img src="docs/assets/gate-dialog-light.png" alt="Approval dialog: the agent vex wants to read mail and write drafts in a 163 inbox, limited to mail sent to a support@ address, so it can draft replies for you to check, for 24 hours. A note says writing a draft does not send it. Buttons: Later, Deny, Approve">
</picture>

- **Read access** lasts for the approved scope and time. Matching reads do not trigger another prompt. Sender, subject and recipient filters use substring matching.
- **Draft access** leaves replies for you to review and send. Check for existing grants too. If the agent also has **direct send** for that sending account, creating a draft sends the message immediately.
- **Review and revoke** access in Agent Access. The audit log records tool calls, including denied requests.

These controls apply to Wicket’s MCP tools. An agent with unrestricted shell access can bypass them. Give it only the MCP connection for this workflow. Mail it reads may reach its model provider.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/gate-dark.png">
  <img src="docs/assets/gate-light.png" alt="Agent Access page: Claude Code is approved to read mail from github.com only, Hermes, my-bot and vex are waiting for approval, Cursor and others are not connected yet">
</picture>

[Connect an agent](#connect-an-agent-in-3-steps) · [Permission model](docs/agent-gate.md)

## Other features

| Feature | What to try |
| --- | --- |
| Quick Look | Click an attachment name to preview a PDF, image, Word document or spreadsheet without saving it to Downloads. |
| [Local contacts](docs/contacts.md) | Save a sender and find any of their addresses by name when composing. |
| Markdown | Preview a formatted reply before sending. Wicket includes a plain-text copy. |
| [Authenticator](docs/totp.md) | Keep rotating two-factor codes alongside email codes. Secrets are stored in macOS Keychain. |
| Screenshot privacy | Press <kbd>⇧⌘H</kbd> to blur addresses and codes. Review the image before sharing. |

<table>
<tr>
<td width="50%"><img src="docs/assets/codes-light.png" alt="Codes view: GitHub, Alipay and Cloudflare codes, each with a copy button"></td>
<td width="50%"><img src="docs/assets/totp-light.png" alt="Authenticator: codes and countdowns for GitHub, Google, Cloudflare and AWS"></td>
</tr>
</table>

## Quick Start

**Get the app (recommended)**

1. Download `Wicket_0.20.0_aarch64.app.tar.gz` from [the download page](https://wicket.webkubor.online/en/#install) (Apple Silicon, macOS 11+).
2. Double-click to unpack and drag Wicket.app into Applications.
3. First launch: right-click Wicket.app in Finder → Open → Open.

> Wicket isn't notarized by Apple yet, so macOS stops it the first time. You can also click Open Anyway in System Settings → Privacy & Security. After that it opens normally, and in-app updates verify their signature before installing. On an Intel Mac, [build from source](desktop/README.md#构建-app).

The `wicket` CLI comes inside the app. Adding a mailbox doesn't use your login password: Gmail needs an app password, 163/126 a client authorization code, QQ an authorization code.

**Connect local AI agents in one command (installs Skill + writes MCP config)**

```bash
curl -fsSL https://wicket.webkubor.online/install-agent.sh | bash
```

**Just the CLI** (Python 3.9+, no third-party dependencies)

```bash
git clone https://github.com/webkubor/wicket.git && cd wicket && ./install.sh
```

## Connect an agent in 3 steps

1. **Connect**: open Agent Access in Wicket and click Connect next to your agent. To do it by hand, add this to the agent's MCP config:
   ```json
   {"mcpServers": {"mail": {"command": "wicket", "args": ["mcp", "--agent", "claude-code"]}}}
   ```
2. **Limit access** to the MCP tools. Keep unrestricted shell and Keychain access disabled for this agent.
3. **Test** the request above. Approve read and draft only, review the reply in Wicket and revoke access when done.

## CLI cheat sheet

Wicket leaves Apple Mail closed by default. To use it explicitly, run `WICKET_CHANNELS=mail wicket accounts`. Combine channels with commas, for example `WICKET_CHANNELS=imap,mail wicket list`.

```bash
wicket accounts                       # which mailboxes do I have
wicket list --limit 3                 # latest mail across all accounts (omit --account for all)
wicket search --query GitHub          # search every account
wicket codes                          # find verification codes everywhere
wicket read --account <email> --id 0  # read a message
wicket totp codes                     # 2FA codes
wicket list --json                    # structured output for scripts and agents
wicket-tui                            # terminal UI
```

Full commands, mail channels, config and known limits: [docs/cli.md](docs/cli.md). JSON format: [docs/json-contract.md](docs/json-contract.md). Authenticator: [docs/totp.md](docs/totp.md). (Docs are in Chinese.)

## FAQ & Troubleshooting

- **macOS says the app can't be opened**: Wicket is not notarized by Apple yet. Right-click `Wicket.app` in Finder → Open → Open, or allow it in System Settings → Privacy & Security.
- **Mailbox sign-in fails**: Use an app password (Gmail) or client authorization code (163/126/QQ), not your web login password.
- **Prevent agents from bypassing MCP**: Block `wicket` and `security` shell commands in your agent's permission settings and leave only the MCP server enabled.
- **Compatibility**: macOS 11+ only (prebuilt app for Apple Silicon); Outlook, Hotmail and Exchange are currently unsupported.

API & reference docs: [CLI reference](docs/cli.md) · [JSON contract](docs/json-contract.md) · [Permission model](docs/agent-gate.md) · [Full FAQ](https://wicket.webkubor.online/en/#faq) · [Changelog](CHANGELOG.md) · [Report a security issue](SECURITY.md)

## Contributing

- Run tests: `python3 -I -m unittest discover -s tests -v`
- Desktop app development (the UI runs in a browser with fake data): [desktop/README.md](desktop/README.md)
- The website lives in `site/`; design notes in [site/DESIGN.md](site/DESIGN.md)

Issues and PRs welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to report bugs and send changes. The app's sidebar also links straight to GitHub to star the repo or open an issue.

## Privacy & Open Source

Wicket was designed from day one to protect your privacy: mail passwords and 2FA secrets stay in the macOS Keychain, mail connects directly over IMAP with no relay server, and there is no private feedback API. The desktop app counts anonymous active devices only—no mail content, account info, or device IDs, and you can turn it off in Settings (or set `DO_NOT_TRACK=1`). The receiving server sees the request source IP at the network layer but does not store it; the CLI, MCP server, and background mail checks never report. Both the desktop app and CLI are open source under the [MIT license](LICENSE) so anyone can audit every line.

- **Feature requests & bugs**: open a [GitHub Issue](https://github.com/webkubor/wicket/issues)
- **Support the project**: if Wicket helps you, a Star on GitHub helps more privacy-conscious people discover and trust it

<details>
<summary>Buy the author a coffee (WeChat Pay / Alipay)</summary>
<br>
<table>
  <tr>
    <td align="center"><img src="site/assets/sponsor/wechat.png" width="200" alt="WeChat Pay QR code"><br><sub>WeChat Pay</sub></td>
    <td align="center"><img src="site/assets/sponsor/alipay.png" width="200" alt="Alipay QR code"><br><sub>Alipay</sub></td>
  </tr>
</table>
</details>

## License

[MIT](LICENSE)

---

<div align="center">

If Wicket helps, a star helps more people find the little door.<br>
Releases and behind-the-scenes on X: [@doctorDacker](https://x.com/doctorDacker)

</div>
