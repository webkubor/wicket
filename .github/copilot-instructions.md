# Copilot Instructions for Wicket

Follow `AGENTS.md` at the repository root.

Key rules:
- Preserve strict privacy invariants: desktop telemetry is limited to anonymous active device count (`user_active` only, opt-out in Settings and `DO_NOT_TRACK=1`, first-run notice gate, no device IDs, accounts, mail content, or environment info beyond app version; receiving server sees source IP at the network layer but does not store it; CLI, MCP, and background mail checks never report), no private feedback API, and keep credentials in macOS Keychain via stdin only.
- Keep `scripts/` Python 3.9+ standard-library only (zero third-party runtime dependencies).
- After editing `site/`, always run `node site/scripts/check.mjs` and keep `llms.txt` identical to `site/llms.txt` and FAQ HTML identical to JSON-LD `FAQPage`.
- After editing `desktop/src/`, always run `cd desktop && pnpm test && pnpm build`.
- Never include real emails, tokens, or personal mailbox content in code, tests, fixtures, or screenshots.
