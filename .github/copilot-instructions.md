# Copilot Instructions for Wicket

Follow `AGENTS.md` at the repository root.

Key rules:
- Preserve strict privacy invariants: no analytics/telemetry, no remote feedback API, keep credentials in macOS Keychain via stdin only.
- Keep `scripts/` Python 3.9+ standard-library only (zero third-party runtime dependencies).
- After editing `site/`, always run `node site/scripts/check.mjs` and keep `llms.txt` identical to `site/llms.txt` and FAQ HTML identical to JSON-LD `FAQPage`.
- After editing `desktop/src/`, always run `cd desktop && pnpm test && pnpm build`.
- Never include real emails, tokens, or personal mailbox content in code, tests, fixtures, or screenshots.
