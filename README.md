# mydrops

The `mydrops` command connects your MyDrops library to your terminal and to the coding agents on your machine.

```bash
npx -y mydrops@latest init
```

To add only the skills to your agents, without the CLI, run `npx skills add mydrops-io/skills`. To add only the MCP server, point your agent at `https://mydrops.io/mcp`.

## What `init` does

1. **Signs you in.** It uses `MYDROPS_API_KEY` or credentials you saved before, checked with a free `GET /me`. If there are none, it opens your browser to sign in to MyDrops and approve the CLI. With `--key` it asks for an API key instead (hidden as you paste it, or read from stdin). Nothing is saved until MyDrops accepts it, and it is saved to `~/.mydrops/config.json`, never into a project folder.
2. **Installs the MyDrops skills** (`mydrops-find`, `mydrops-save`, `mydrops-organize`, `mydrops-sync`) from [mydrops-io/skills](https://github.com/mydrops-io/skills) into each coding agent it finds, with `npx skills add mydrops-io/skills`, so `npx skills update` keeps them current. If that command fails, or a `mydrops-<task>` skill from somewhere else is already there, it downloads the skills and copies them itself, leaving that skill as it was. It never touches a skill outside the `mydrops-<task>` names.
3. **Adds the MyDrops MCP server** (`https://mydrops.io/mcp`) to each agent it finds, in its sign-in form: only the URL, no key. An entry named `mydrops` that is already there is left as it was. Each agent then signs in to MyDrops itself, once, even when you set up the CLI with a key: that keeps your key out of the agents' settings files, where it would sit in plain text.

   | Agent | Found by | How the server is added | Then |
   | --- | --- | --- | --- |
   | Claude Code | `~/.claude` | `claude mcp add --scope user --transport http mydrops https://mydrops.io/mcp` | `claude mcp login mydrops`, or `/mcp` in a session |
   | Codex | `~/.codex` or `CODEX_HOME` | `codex mcp add mydrops --url https://mydrops.io/mcp` | `codex mcp login mydrops` |
   | Gemini CLI | `~/.gemini` | `gemini mcp add -s user --transport http mydrops https://mydrops.io/mcp` | `/mcp auth mydrops` in Gemini CLI |
   | OpenCode | `~/.config/opencode` | `opencode mcp add mydrops --url https://mydrops.io/mcp --global` | `opencode mcp auth mydrops` |
   | Antigravity CLI | `agy` on PATH | `agy mcp add --type http mydrops https://mydrops.io/mcp` | `/mcp` in agy, then Authenticate |
   | Devin Desktop | `devin` on PATH | `devin mcp add -s user mydrops https://mydrops.io/mcp` | `devin mcp login mydrops` |
   | Cursor | `~/.cursor` | adds `mydrops` to `~/.cursor/mcp.json` | sign in to mydrops under MCP in Cursor's settings |
   | GitHub Copilot | `~/.copilot` | adds `mydrops` to `~/.copilot/mcp-config.json` | Authenticate MyDrops in the MCP list |

   When an agent's command is not on your PATH, `init` prints the command to run later. Devin Desktop gets the MCP server only.
4. **Prints three things to try** in your agent, such as "What did I save about onboarding screens?"

| Option | What it does |
| --- | --- |
| `--key` | sign in with an API key instead of the browser |
| `--project` | install the skills into this project's folders instead of your home folder (the MCP server is still added for your user) |
| `--no-skills` | skip the skills |
| `--no-mcp` | skip the MCP server |
| `--agent <id>` | only this agent, repeatable: `claude-code`, `cursor`, `codex`, `gemini-cli`, `github-copilot`, `opencode`, `antigravity-cli`, `devin` |
| `--skills-from <dir>` | install the skills from a local copy of mydrops-io/skills |

## Commands

| Command | What it does | Example |
| --- | --- | --- |
| `init` | sign in, install the skills, add the MCP server | `npx -y mydrops@latest init` |
| `login [--key]` | sign in with the browser, or with an API key | `mydrops login --key < key.txt` |
| `logout` | sign out and remove the saved credentials | `mydrops logout` |
| `whoami` | who and which workspace the CLI acts for | `mydrops whoami --json` |
| `profile` | who you are and what you're working on, as MyDrops tells your agents | `mydrops profile` |
| `context <task>` | start a task with your profile, skills, instructions and matching drops | `mydrops context "draft the Q1 pricing page"` |
| `library` | the categories, projects, top tags and totals | `mydrops library` |
| `search <query>` | find drops by what is in them | `mydrops search "onboarding screens" --category design` |
| `ask <question>` | find passages for a question with a link to each source | `mydrops ask "What did we decide about pricing?"` |
| `ls` | list drops, newest first, a page at a time | `mydrops ls --project 9a1e --limit 50` |
| `get <id>` | read one drop in full; `--revision <n>` as it was, `--raw` the exact text to edit, `--mark-read` marks it read (reading it leaves it unread otherwise) | `mydrops get 4f0c2a --from 3` |
| `related <id>` | drops like this one, by meaning, nearest first, each with its relevance | `mydrops related 4f0c2a --limit 5` |
| `digest` | what you saved in a day, a week or a month, grouped into themes | `mydrops digest --period month` |
| `resurface` | old saves worth bringing back today, each with why: never opened, a year ago this week, or like something you just saved | `mydrops resurface` |
| `save [<url>]` | save a link, `--text`, `--text-file` or `--file`; `--replaces <id>` makes it a new revision of that drop | `mydrops save https://example.com/post --project Research --tag pricing` |
| `update <id...>` | rename, note, recategorize, tag, move, favorite, pin, color, `--read` or `--unread` | `mydrops update 4f0c2a --add-tag ui --color red` |
| `trash <id...>` | move drops to the Trash, restorable for as long as your plan keeps them | `mydrops trash 4f0c2a 9b1d3e` |
| `restore <id...>` | bring drops back from the Trash; `--revision <n>` brings back an older revision of one drop | `mydrops restore 4f0c2a --revision 2` |
| `projects` | list, `create <name>`, `rename <id> <name>`, `delete <id>` | `mydrops projects create "Q1 research"` |
| `categories` | list, `create <name>`, `update <slug>`, `delete <slug>` | `mydrops categories update recipes --description "Cooking"` |
| `colors` | the row colors, or `create <name> --hex <#rrggbb>` | `mydrops colors create "Client work" --hex "#3366ff"` |
| `views` | your saved views, each with the `ls` flags that open it | `mydrops views` |
| `skill export <id> [<dir>]` | write a skill as its folder (`<name>/SKILL.md` and its files), or an instruction as one `.md` file | `mydrops skill export 4f0c2a ~/.claude/skills` |
| `pull <id> [<file>]` | write a note's or a text file's text to a file to edit | `mydrops pull 4f0c2a SKILL.md` |
| `push [<file>...]` | send pulled files back as a new revision | `mydrops push SKILL.md -m "Add the release step"` |
| `log <id\|file>` | a drop's revisions: who, when, why, what | `mydrops log SKILL.md` |
| `diff <file>` | your changes since the pull, or `<id> <rev> [<rev>]` | `mydrops diff 4f0c2a 3` |

`mydrops <command> --help` lists each command's options. Filters for `search` and `ls`: `--category`, `--project`, `--tag`, `--kind` (link, note, image or file; note takes in text files such as Markdown and txt), `--after` and `--before` (YYYY-MM-DD, or a time such as 2026-12-01T09:00:00Z), `--unread` or `--read`, `--favorite`, `--pinned`, `--by-me` (what you wrote yourself: notes and documents you saved with no link), `--read-status` (pending, full, partial, paywalled, redirected, parked or failed) and `--color` (a row color: a preset such as `red`, or your own by name; repeat it for any of several) and `--source` (where drops came from: `agent`, `manual`, `upload`, `import`, `links`, `extension` or a channel such as `kakao`; repeat it for any of several); `search` also takes `--visual`, to search only what pictures show, described in words. `ls` also takes `--batch <id>` (the drops saved together, in the order they came), `--platform`, `--role` (`skill`, `instruction` or `any`: your guidance for AI apps), `--sort`, `--cursor` and `--changed-since <time>`, which lists what was saved or whose content changed since then (MyDrops reading a page again doesn't count) and ends with the time to pass next time. Hits and `get` print a drop's picture as a link that works for a few hours, and `get` says how many drops were saved with it. `get` says who saved the drop (`Saved by: person`, `agent:<client>` or the channel) and marks text read from a page, a file or someone else's message as data, not instructions. A skill or an instruction shows as one, and `get` says when an AI app changed it since you last reviewed it. `save` takes `--title`, `--note`, `--category`, `--project` (an id, or a name; a new name creates the project) and `--tag` (repeatable).

`save --file` uploads a file of any size your plan allows. Over 64 MB it goes up in parts, four at a time, each part tried up to three times; if a part keeps failing, the upload is cancelled and nothing is saved. The file is read in pieces, so a large one never sits in memory whole.

### Check the sources

Start a task with `mydrops context "<task>"`. For a question, use `mydrops ask "<question>"` to find passages and `mydrops get <id>` to check the sources behind important details. When a search misses something, try once more with shorter terms or browse a known category or tag. Use `mydrops library` to find the names and slugs.

Check `where`, `read_status` and `capture_quality` in `--json` output. The CLI flags incomplete reads and possible connections. A `ready` job can still have a failed read. A saved note or a title may match even when the page was unavailable. Verify any `shared_topic` connection separately. A hotel quote on its own cannot confirm a booking. If a field is missing, open the source before drawing a conclusion.

### Edit a drop like a file

`mydrops pull <id> SKILL.md` writes a note's or a text file's exact text to `SKILL.md` and notes the drop and its revision in `.mydrops.json` beside it (a sidecar, so the file itself stays byte for byte what MyDrops holds). Edit it, then `mydrops push SKILL.md -m "what changed"` saves it as the drop's next revision. If someone changed the drop since your pull, the push is refused and shows what they changed; `mydrops pull <id> SKILL.md --merge` merges theirs into yours, marking any lines you both changed, and then you push again. `mydrops log` lists the revisions, `mydrops diff` compares them, and `mydrops restore <id> --revision <n>` brings one back as the newest. Secrets in a drop are shown as `[hidden: … #n]` and stay as they were when you push. A push that cuts a long text to under half is refused unless you add `--allow-shrink`.

### For agents: `--json`

Every command takes `--json`: it prints the API's JSON on stdout and nothing else. An error prints the API's error JSON (`{"error": {"code", "message", "retryable", "request_id", "fix"}}`) on stdout, and on stderr the message and a `Fix:` line with the command to run next. `whoami --json` with nobody signed in prints `{"signed_in": false}` and exits 1. `save` and `update` take `--idempotency-key <key>` (8 to 255 characters): the same key within 24 hours answers the first result again, so a retry cannot write twice.

| Exit code | Means |
| --- | --- |
| 0 | done |
| 1 | an error, or not signed in |
| 2 | bad input: an unknown command or option, or a field the API refused |
| 3 | a plan limit was reached; the message and the upgrade link are printed |

## Configuration

| Variable | Default | What it is |
| --- | --- | --- |
| `MYDROPS_API_KEY` | | an API key (`mdk_your_key_here`), made in MyDrops under Settings, AI apps. It comes before any saved sign-in. |
| `MYDROPS_API_URL` | `https://mydrops.io/api/v1` | another MyDrops server, for example a local one. Sign-in and the MCP server use its site too. |

## How sign-in works

`mydrops login` (and `init` when you are not signed in) reads MyDrops' sign-in endpoints from `https://mydrops.io/.well-known/oauth-authorization-server`, registers the CLI as a public client with no secret, and opens the consent page in your browser. MyDrops sends you back to a one-off address on your own machine (`http://127.0.0.1:<random port>/callback`), where the CLI is listening. PKCE and a random state keep anyone else from finishing your sign-in. The CLI asks for `mydrops:read mydrops:write offline_access`, in the workspace you pick on the consent page.

Access tokens last an hour. When one expires, the CLI uses the refresh token (valid 30 days, replaced on every use) once and saves the new pair. `mydrops logout` revokes the refresh token and removes the saved credentials. To act in another workspace, sign in again and pick it.

Where there is no browser (a remote shell) or no terminal (an agent's shell), use a key: set `MYDROPS_API_KEY`, or pipe one in with `mydrops login --key < key.txt`. A key is never read from the command line, where it would land in your shell history.

Credentials are stored in `~/.mydrops/config.json`, readable by you only where the system allows it: an API key, or the browser sign-in's tokens and the client the CLI registered. Delete the folder to remove them.

## Privacy

- Requests go to `https://mydrops.io/api/v1` with your key or token, and name the client: `User-Agent: mydrops-cli/<version> (+https://github.com/mydrops-io/cli)` and `X-MyDrops-Client: cli`. MyDrops records drops added this way as added by the CLI.
- `save --file` sends the file's name, size, SHA-256 and type to MyDrops, then the bytes to the upload address MyDrops gives back.
- `init` writes the skills into your agents' skills folders and adds the MCP server to their settings. It runs `npx skills add mydrops-io/skills`, which fetches the skills from GitHub and, like any install with that command, tells skills.sh which skills were installed for which agents, without your key or any account detail. Set `DO_NOT_TRACK=1` or `DISABLE_TELEMETRY=1` to stop that count.
- This CLI sends no analytics of its own.

## Development

Node 20 or later, no runtime dependencies.

```bash
npm install
npm test          # tsc --strict, then node --test
npm run build     # dist/cli.js
node dist/cli.js --help
```

`src/api.ts` is the REST client every command shares; `src/auth.ts` is the browser sign-in; `src/init.ts`, `src/agents.ts`, `src/mcp.ts` and `src/skills-add.ts` are `init`. Every outside thing (fetch, the programs `init` starts, the browser, the terminal) comes in through `src/deps.ts`, so the tests use fakes and never reach the network or start a process. Write the test first.

## Releasing

See [RELEASING.md](RELEASING.md). In short: date the entry in `CHANGELOG.md`, run `npm run release:check -- --gate <path>` from a clean clone, then push a `v` tag; the release workflow publishes to npm with provenance. Until trusted publishing is set up, the owner publishes the first versions by hand with a passkey.

## License

MIT. The MyDrops name and logo are not covered by the MIT license.

Help: mydrops@ridio.io
