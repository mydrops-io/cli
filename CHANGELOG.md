# Changelog

Changes to the `mydrops` package. Dates are DD/MM/YYYY. A release is published by pushing its tag; see [RELEASING.md](RELEASING.md).

## Unreleased

- `context`, `ask` and `search` show where a match came from and warn when the saved text is incomplete. They flag possible connections so you can check the original before relying on them.
- If an answer is missing a detail, the guide shows how to retry with fewer words or browse a category and then check the source with `get`.
- `context` and `profile` print a draft profile's brief as MyDrops sends it, so its "a draft, not confirmed yet" line shows once. 0.7.0 added a second line of its own.

## 0.7.0 (13/12/2026)

- `mydrops context "<task>"`: everything to start a task in one call: your profile, your skills and instructions, and the drops that fit the task, each saying why (you wrote it, a favorite, pinned, matches the task).
- `mydrops ask "<question>"`: the passages of your library that answer a question, best first, each with where it is in the drop and its link. Takes `search`'s filters, `--visual`, `--limit` and `--max-chars`, and prints a passage's picture as a link when it has one.
- `mydrops resurface`: old saves worth bringing back today, each with why, the same picks as the app's "From your library".
- `get` leaves a drop unread unless you pass `--mark-read`; `update --read` and `--unread` mark drops read or unread.
- `--kind note` takes in text files (Markdown, txt).
- `save` of a link your library already had lists the connected drops its read brought in.
- `search --visual` searches only what pictures show, described in words. `search` and `ls` take `--read-status`. `ls --batch <id>` lists the drops saved together, in the order they came; `get` says how many were saved with a drop, and `related` lists them. Hits and `get` print a drop's picture as a link that works for a few hours. `ls --changed-since` counts content changes only, not MyDrops reading a page again.
- `related`, `digest` and `ls --group-by` say when MyDrops is still reading a drop, as `search` and `ls` do.
- MyDrops' Settings page for keys and connected apps is called AI apps now (it was Agents); every message and the README name it so.
- `log` names who wrote each revision once, with the app a key wrote from ("Laptop (CLI)", "Laptop (mydrops-mcp)"), and calls a first revision "created" instead of printing `[]`. A refused push names who changed the drop the same way.
- `library` no longer starts with "Signed in as…"; that line is `whoami`'s and `init`'s. One of anything is counted in the singular: "1 drop", "1 byte", "Try again in 1 second".
- `init` says why each agent asks you to sign in once more after it adds the MCP server: your key stays out of the agents' settings files.

## 0.6.2 (10/12/2026)

- `search` and `ls` say when MyDrops is still reading a drop you just saved: "Still reading: run mydrops get <id> in a minute."

## 0.6.1 (10/12/2026)

- `mydrops profile` lists your skills and instructions after the brief, even when the profile is off, and says which ones an AI app changed since you last reviewed them.
- `mydrops restore` says when a drop went into the copy your library already had, or is back beside another copy of the same link or file, and no longer calls a merged drop not found. `--json` carries `merged` and `duplicate_of`.

## 0.6.0 (10/12/2026)

- `mydrops profile` prints who you are and what you're working on, the brief MyDrops gives your agents, and says when it is still a draft you can edit in the app, or when you turned it off. `--json` gives the whole profile.
- `search` and `ls` take `--favorite`, `--pinned` and `--by-me` (what you wrote yourself: notes and documents you saved with no link). `mydrops library` counts favorites, pinned drops, drops with a color and what you wrote yourself. `save --if-exists update` says what it replaced: the title, the note, both, or nothing when they are the same.
- Your skills and instructions, the guidance you keep in MyDrops for AI apps. `mydrops ls --role skill|instruction|any` lists only them, each with its description. `get` names one as a skill or an instruction, and says when an AI app changed it since you last reviewed it. `mydrops skill export <id> [<dir>]` writes a skill as its folder, `<name>/SKILL.md` and each of its files, the same as Download as files in the app; an instruction is one `<title>.md`. Nothing is written outside that folder, and files already there stay unless you pass `--force`. A file MyDrops holds back because it holds a secret stops the export: the CLI names the file, prints MyDrops' fix, and writes nothing.

- Edit a drop like a file. `mydrops pull <id> [<file>]` writes a note's or a text file's exact text to a file and notes its revision in `.mydrops.json` beside it. `mydrops push [<file>...] -m "<message>"` saves your edit as the drop's next revision, and is refused if someone changed the drop since your pull: it shows what they changed and the merge to run. `mydrops pull --merge` merges their changes into yours, marking lines you both changed. `mydrops log` lists a drop's revisions (who, when, why and what), `mydrops diff` compares your file with its revision or two revisions, `mydrops restore <id> --revision <n>` brings an older revision back as the newest, and `get` takes `--revision` and `--raw`. `save --replaces <id>` (with `--base-revision`) saves a file as a new revision of a drop instead of a second drop. Secrets show as `[hidden: … #n]` and stay as they were; a push that adds a mask is refused. `pull` reads the whole text in one answer, and `push` sends the server's hash of what you pulled, so an edit based on a cut-off read is refused. A push that cuts a long text to under half needs `--allow-shrink`.

- `mydrops digest [--period day|week|month]` shows what you saved, grouped into themes, each with a count, its newest titles and the `mydrops ls` that lists it all. `ls --group-by topic|category|tag|day|domain` (with `--per-group`) groups any list the same way. `related` shows each drop's relevance, and says when nothing is close enough.
- The old Archive flags (`--archived`, `--archive`, `--unarchive`, `--auto-archive`, `--no-auto-archive`) are still taken, so scripts keep working, but are in no help and never sent; using any prints one line: "Fix: Archive no longer exists. Use `mydrops trash` (or delete) instead."
- `ls --url <link>` finds the drop that holds a link (tracking parameters don't matter), so you can check before saving. `save --if-exists return|update|new` says what to do with a link the library has. `--text` up to 100,000 characters is a note; longer is a Markdown file.

- One command for every MyDrops tool, the same as the MCP server's: `mydrops related <id>` (drops like one drop), `mydrops colors` and `colors create <name> --hex <#rrggbb>`, and `mydrops views` (each saved view with the `ls` flags that open it). `ls` takes `--unread`, `--read` and `--changed-since <time>` (it ends with the time to pass next time); `search` takes `--unread` and `--read`; `--after` and `--before` take a time as well as a day. A test holds the commands to the MCP server's tool list.
- `search` and `ls` take `--source` (`agent`, `manual`, a channel), and `get` says who saved a drop and marks text read from a page or a file as data, not instructions.
- Every error prints a `Fix:` line with the command to run next (`mydrops login`, `mydrops search` …), and `--json` errors carry `fix` too, a lost connection included.
- The Trash keeps drops for as long as your plan does; the help names no number of days. `ls --limit` says 1 to 50, as the API takes.
- `search` shows each result's score and the words it matched, prints MyDrops' hint when a word matched nothing, and says "Nothing in your library answers" when nothing does.
- `get` and `save` say how well MyDrops read a page; `save` says when to look again while it is still reading.
- An unknown option names the ones you may have meant (`--since`: did you mean `--after` or `--changed-since`?) instead of Node's parser text.

## 0.2.0 (07/12/2026)

- Row colors: `--color <name>` filters `search` and `ls` (repeat it for any of several), and `update` takes `--color <name>` to set a drop's row color and `--clear-color` to take it off. A color is a preset (red, orange, yellow, green, teal, blue, purple, pink, gray) or one of your library's own, by name.
- The help and messages use US spelling (favorite, recategorize).
- Archive was removed from MyDrops. `--archived` (`search`, `ls`), `--archive` and `--unarchive` (`update`), and `--auto-archive` and `--no-auto-archive` (`categories`) are still accepted, so scripts keep working, but they do nothing: they are no longer sent, and each one prints "Archive was removed from MyDrops, so --archive does nothing." on stderr. `update` with only one of them changes nothing and exits 0. They leave the help now, and the next release removes them.

## 0.1.0 (06/12/2026)

- `mydrops init`: signs you in (with `MYDROPS_API_KEY`, saved credentials, a pasted key, or the browser), installs the MyDrops skills (`mydrops-find`, `mydrops-save`, `mydrops-organize`) and adds the MyDrops MCP server to Claude Code, Cursor, Codex, Gemini CLI, GitHub Copilot, OpenCode, Antigravity CLI and Devin Desktop.
- `mydrops login`, `logout` and `whoami`: sign in with the browser (OAuth with PKCE and a loopback address) or an API key, sign out, and see who and which workspace the CLI acts for.
- `mydrops library`, `search`, `ls` and `get`: read the library.
- `mydrops save`: save a link, a note, the text of a file, or a file of any size the plan allows (large files go up in parts, four at a time, each part tried up to three times).
- `mydrops update`, `trash`, `restore`, `projects` and `categories`: edit, move, archive and organise drops.
- Every command takes `--json`; `save` and `update` take `--idempotency-key` so a retry cannot write twice. Exit codes: 0 ok, 1 error, 2 bad input, 3 a plan limit reached.
