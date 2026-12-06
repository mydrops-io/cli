# Changelog

Changes to the `mydrops` package. Dates are DD/MM/YYYY. A release is published by pushing its tag; see [RELEASING.md](RELEASING.md).

## 0.1.0 (06/12/2026)

- `mydrops init`: signs you in (with `MYDROPS_API_KEY`, saved credentials, a pasted key, or the browser), installs the MyDrops skills (`mydrops-find`, `mydrops-save`, `mydrops-organize`) and adds the MyDrops MCP server to Claude Code, Cursor, Codex, Gemini CLI, GitHub Copilot, OpenCode, Antigravity CLI and Devin Desktop.
- `mydrops login`, `logout` and `whoami`: sign in with the browser (OAuth with PKCE and a loopback address) or an API key, sign out, and see who and which workspace the CLI acts for.
- `mydrops library`, `search`, `ls` and `get`: read the library.
- `mydrops save`: save a link, a note, the text of a file, or a file of any size the plan allows (large files go up in parts, four at a time, each part tried up to three times).
- `mydrops update`, `trash`, `restore`, `projects` and `categories`: edit, move, archive and organise drops.
- Every command takes `--json`; `save` and `update` take `--idempotency-key` so a retry cannot write twice. Exit codes: 0 ok, 1 error, 2 bad input, 3 a plan limit reached.
