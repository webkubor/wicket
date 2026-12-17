<div align="center">

<a href="https://wicket.webkubor.online/en/"><img src="docs/assets/banner-en.png" width="860" alt="Wicket: the Mac mail app for you and your agents"></a>

# Wicket

**The Mac mail app for you and your AI agents. You get every inbox in one window and codes in one click; Claude Code and Codex read mail and write drafts over MCP, only after you approve. Free and open source.**

[![Release](https://img.shields.io/badge/download-macOS-1b1b1b)](https://wicket.webkubor.online/en/#install)
[![License: MIT](https://img.shields.io/badge/license-MIT-1b1b1b)](./LICENSE)
[![Platform](https://img.shields.io/badge/platform-macOS%2011%2B%20·%20Apple%20Silicon-1b1b1b?logo=apple&logoColor=white)](https://wicket.webkubor.online/en/#install)

[Website](https://wicket.webkubor.online/en/) · [Watch the 46-second film](https://wicket.webkubor.online/en/#film) · [Download](https://wicket.webkubor.online/en/#install) · [中文](README.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/inbox-dark.png">
  <img src="docs/assets/inbox-light.png" alt="Wicket's main window: two Gmail accounts and a 163 account on the left, All Inboxes in the middle with verification codes shown in the list, a GitHub sign-in code email open on the right">
</picture>

> Heads-up: the app's interface is in Chinese for now. The docs and this README are in English.

## Agents read your mail only when you say yes

Want Claude Code or Codex to fetch a sign-in code or answer support mail, without handing over your mail password? In Wicket, agents never see the password. They ask over MCP, and every request opens this dialog:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/gate-dialog-dark.png">
  <img src="docs/assets/gate-dialog-light.png" alt="Approval dialog: the agent vex wants to read mail and write drafts in a 163 inbox, limited to mail sent to a support@ address, so it can draft replies for you to check, for 24 hours. A note says writing a draft does not send it. Buttons: Later, Deny, Approve">
</picture>

- **Who, what and why**: the dialog names the agent, whether it wants to read mail or write drafts, and its reason.
- **Only the slice it asked for**: scoped to accounts, and optionally to a sender, a subject or a recipient address. Limit it to mail sent to support@example.org and it sees nothing else.
- **Access runs out**: you set the duration and can shorten it. Expired or revoked access stops at once.
- **Drafts only, you press Send**: every message an agent writes waits in Agent Access until you click Send.
- **Everything is logged**: every read, mark and draft goes into an audit log.

Everything you approved, and everything still waiting, is on the Agent Access page. One row per agent: which mailbox it can read, the scope, and how long is left. Revoke any of them at any time.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/gate-dark.png">
  <img src="docs/assets/gate-light.png" alt="Agent Access page: Claude Code is approved to read mail from github.com only, Hermes, my-bot and vex are waiting for approval, Cursor and others are not connected yet">
</picture>

Setup is below: [Connect an agent in 3 steps](#connect-an-agent-in-3-steps).

## Why I built it

I juggle several inboxes, Gmail and 163 among them. Work mail lived in Apple Mail, Gmail in a Chrome tab, 163 in NetEase Mail Master. Checking who wrote to me meant clicking through all of them.

Verification codes were the worst part. A sign-in page counting down, me flipping between three inboxes, then selecting six digits by hand.

Then I started handing work to Claude Code. Having it read mail and fetch codes is genuinely useful, but I didn't want to give it my mail password. With that it could read my bills and DMs, and send mail as me.

So I built Wicket: one mailbox for me and for my agents. A wicket is the small door cut into a big gate: **I use the gate. Agents get the wicket, and I decide whether it opens.**

## What it does

<table>
<tr><td width="56"><img src="docs/assets/icons/inbox.svg" width="40" alt=""></td><td><b>Every inbox, one list</b><br>Multiple Gmail, 163, 126 and QQ accounts in one window. All Inboxes shows everything at once and one search covers it all. Direct IMAP to your mail servers, nothing in between.</td></tr>
<tr><td><img src="docs/assets/icons/code.svg" width="40" alt=""></td><td><b>One-click verification codes</b><br>Wicket spots codes in your mail and shows them right in the list. Click to copy. The Codes view gathers the latest ones from every account.</td></tr>
<tr><td><img src="docs/assets/icons/totp.svg" width="40" alt=""></td><td><b>Built-in 2FA authenticator</b><br>6-digit TOTP codes next to your email codes. Add by scanning, pasting or dropping a QR image, and move everything over from Google Authenticator in one go.</td></tr>
<tr><td><img src="docs/assets/icons/wicket.svg" width="40" alt=""></td><td><b>AI agents use the wicket</b><br>Claude Code, Codex, Cursor and friends read and write mail over MCP only after they ask and you approve. They can only write drafts; you press Send. Every call is logged. Wicket finds the agents on your Mac and connects them in one click.</td></tr>
<tr><td><img src="docs/assets/icons/inbox.svg" width="40" alt=""></td><td><b>Write in Markdown, send a formatted email</b><br>Headings, bold, lists, links, quotes and tables go out as a formatted HTML email, with a plain-text copy for mail apps that only show text. Drafts from agents work the same way. (Next release)</td></tr>
<tr><td><img src="docs/assets/icons/inbox.svg" width="40" alt=""></td><td><b>Contacts</b><br>Keep several addresses per person, plus phone and WeChat. Type a name when composing to fill in the address and see whether each recipient is saved; save a sender from any message. Stored only on this Mac. (next release)</td></tr>
<tr><td><img src="docs/assets/icons/redact.svg" width="40" alt=""></td><td><b>One-click redact</b><br>Before you share a screenshot, one click (<kbd>⇧⌘H</kbd>) blurs your addresses and codes. No more scribbling over them by hand.</td></tr>
<tr><td><img src="docs/assets/icons/keychain.svg" width="40" alt=""></td><td><b>Secrets stay in the macOS Keychain</b><br>Mail passwords and 2FA secrets live in the Keychain; config files only hold references. No account, no Wicket server.</td></tr>
<tr><td><img src="docs/assets/icons/palette.svg" width="40" alt=""></td><td><b>15 Morandi palettes</b><br>From the Bloom palette, light and dark. Frosted-glass sidebar, trackpad swipes and a <kbd>⌘K</kbd> command bar.</td></tr>
<tr><td><img src="docs/assets/icons/terminal.svg" width="40" alt=""></td><td><b>A CLI, too</b><br>The app ships with the <code>wicket</code> command, built on the Python standard library alone. List, search, read, pull codes, and add <code>--json</code> for scripts and agents.</td></tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/assets/codes-light.png" alt="Codes view: GitHub, Alipay and Cloudflare codes, each with a copy button"></td>
<td width="50%"><img src="docs/assets/totp-light.png" alt="Authenticator: codes and countdowns for GitHub, Google, Cloudflare and AWS"></td>
</tr>
</table>

## Install

**Get the app (recommended)**

1. Download `Wicket_0.14.1_aarch64.app.tar.gz` from [the download page](https://wicket.webkubor.online/en/#install) (Apple Silicon, macOS 11+).
2. Double-click to unpack and drag Wicket.app into Applications.
3. First launch: right-click Wicket.app in Finder → Open → Open.

> Wicket isn't notarized by Apple yet, so macOS stops it the first time. You can also click Open Anyway in System Settings → Privacy & Security. After that it opens normally, and in-app updates verify their signature before installing. On an Intel Mac, [build from source](desktop/README.md#构建-app).

The `wicket` CLI comes inside the app. Adding a mailbox doesn't use your login password: Gmail needs an app password, 163/126 a client authorization code, QQ an authorization code.

**Just the CLI** (Python 3.9+, no third-party dependencies)

```bash
git clone https://github.com/webkubor/wicket.git && cd wicket && ./install.sh
```

## Connect an agent in 3 steps

1. **Connect**: open Agent Access in Wicket and click Connect next to your agent. To do it by hand, add this to the agent's MCP config:
   ```json
   {"mcpServers": {"mail": {"command": "wicket", "args": ["mcp", "--agent", "claude-code"]}}}
   ```
2. **Close the back door**: in the agent's permission settings, block the `wicket` and `security` shell commands and leave it only MCP. The wicket is a policy layer, not OS isolation; an agent with a shell could otherwise walk around it.
3. **Approve**: put the agent to work. When it asks, Wicket shows the approval dialog above, where you pick accounts, scope and duration. Drafts it writes go out only when you press Send.

Rules and storage details: [docs/agent-gate.md](docs/agent-gate.md) (in Chinese).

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

## FAQ

Supported providers, Outlook, Windows, where passwords are stored: see the [FAQ on the website](https://wicket.webkubor.online/en/#faq).

## Roadmap

- [x] Unified inbox for many accounts, one-click codes
- [x] Agent access over MCP, one-click connect for local agents
- [x] Authenticator (0.6.0)
- [x] Daily mail digest, pushed to Feishu / WeCom (0.7.0)
- [x] Agent Mail, Cloudflare forwarding addresses, authenticator icons (0.8.0)
- [x] One-click redact for screenshots
- [x] Frosted glass, trackpad swipes, <kbd>⌘K</kbd> command bar

Want something else? [Open an issue](https://github.com/webkubor/wicket/issues).

## Contributing

- Run tests: `python3 -I -m unittest discover -s tests -v`
- Desktop app development (the UI runs in a browser with fake data): [desktop/README.md](desktop/README.md)
- The website lives in `site/`; design notes in [site/DESIGN.md](site/DESIGN.md)

Issues and PRs welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to report bugs and send changes. The app's sidebar also links straight to GitHub to star the repo or open an issue.

## License

[MIT](LICENSE)

---

<div align="center">

If Wicket helps, a star helps more people find the little door.<br>
Releases and behind-the-scenes on X: [@doctorDacker](https://x.com/doctorDacker)

</div>
