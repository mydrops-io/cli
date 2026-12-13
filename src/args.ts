// The command line, as fixed in the public contract:
//   mydrops init | login | logout | whoami | profile | context | library | search | ask | ls | digest | resurface |
//           get | related | save | update |
//           trash | restore | projects | categories | colors | views | pull | push | log | diff
// Every command takes --json (the API's JSON on stdout, nothing else) and --help.
import { parseArgs } from "node:util";
import type { ParseArgsConfig } from "node:util";

import { AGENT_IDS } from "./agents.ts";
import type { Query } from "./api.ts";

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

type Options = NonNullable<ParseArgsConfig["options"]>;

export interface CommandSpec {
  name: string;
  usage: string;
  summary: string;
  examples: string[];
  options: Options;
  /** One line per option for --help, in the order shown. */
  help: [string, string][];
}

const json: Options = { json: { type: "boolean", default: false } };
const S = { type: "string" } as const;
const B = { type: "boolean", default: false } as const;
const M = { type: "string", multiple: true } as const;

const FILTERS: [string, string][] = [
  ["--category <slug>", "only drops in this category"],
  ["--project <id>", "only drops in this project"],
  ["--tag <tag>", "only drops with this tag"],
  ["--kind <kind>", "link, note (text files too: Markdown, txt), image or file"],
  ["--after <date>", "saved on or after this day, YYYY-MM-DD (or a time, 2026-12-01T09:00:00Z)"],
  ["--before <date>", "saved before this day, YYYY-MM-DD (or a time)"],
  ["--unread, --read", "only drops you haven't opened yet, or only ones you have"],
  ["--favorite", "only favorites"],
  ["--pinned", "only drops you pinned"],
  ["--by-me", "only what you wrote yourself: notes and documents you saved with no link"],
  ["--color <name>", "only drops with this row color, repeatable (any of them): a preset such as red or blue, or your own by name"],
  ["--source <name>", "only drops that came from here, repeatable (any of them): agent, manual, upload, import, links, extension, or a channel such as kakao or email"],
  ["--read-status <s>", "only drops MyDrops read this way: pending (still reading), full, partial, paywalled, redirected, parked or failed"],
];

export const COMMANDS: CommandSpec[] = [
  {
    name: "init",
    usage: "mydrops init [--key] [--project] [--no-skills] [--no-mcp] [--agent <id>...]",
    summary: "sign in, install the MyDrops skills and add the MCP server to the coding agents on this machine",
    examples: ["npx -y mydrops@latest init", "mydrops init --agent claude-code --agent codex", "mydrops init --no-mcp --project"],
    options: { key: B, project: B, "no-skills": B, "no-mcp": B, agent: M, "skills-from": S },
    help: [
      ["--key", "sign in with an API key (asked for, hidden, or read from stdin) instead of the browser"],
      ["--project", "install the skills into this project's folders, not your home folder"],
      ["--no-skills", "skip the skills"],
      ["--no-mcp", "skip the MCP server"],
      ["--agent <id>", `only this agent, repeatable: ${AGENT_IDS.join(", ")}`],
      ["--skills-from <dir>", "install the skills from a local copy of mydrops-io/skills"],
    ],
  },
  {
    name: "login",
    usage: "mydrops login [--key]",
    summary: "sign in with the browser, or with an API key, and save it to ~/.mydrops/config.json",
    examples: ["mydrops login", "mydrops login --key", "mydrops login --key < key.txt"],
    options: { key: B },
    help: [["--key", "paste an API key (hidden), or pipe it on stdin, instead of the browser"]],
  },
  { name: "logout", usage: "mydrops logout", summary: "sign out and remove the saved credentials", examples: ["mydrops logout"], options: {}, help: [] },
  { name: "whoami", usage: "mydrops whoami", summary: "who and which workspace the CLI acts for", examples: ["mydrops whoami", "mydrops whoami --json"], options: { ...json }, help: [] },
  { name: "profile", usage: "mydrops profile", summary: "who you are and what you're working on, as MyDrops tells your agents", examples: ["mydrops profile", "mydrops profile --json"], options: { ...json }, help: [] },
  {
    name: "context",
    usage: "mydrops context <task> [--limit <n>]",
    summary: "everything to start a task: your profile, your skills and instructions, and the drops that fit it, with why",
    examples: ['mydrops context "draft the Q1 pricing page"', 'mydrops context "plan the offsite" --limit 3 --json'],
    options: { ...json, limit: S },
    help: [["--limit <n>", "how many drops, 1 to 20 (default 8)"]],
  },
  { name: "library", usage: "mydrops library", summary: "the workspace's categories, projects, top tags and totals", examples: ["mydrops library --json"], options: { ...json }, help: [] },
  {
    name: "search",
    usage: "mydrops search <query> [--category --project --tag --kind --color --source --after --before --unread --favorite --pinned --by-me --read-status --visual --limit]",
    summary: "find drops by what is in them: titles, text, notes, words in pictures, pages of files",
    examples: ['mydrops search "onboarding screens"', 'mydrops search pricing --category research --after 2026-11-01 --json'],
    options: { ...json, category: S, project: S, tag: S, kind: S, color: M, source: M, after: S, before: S, unread: B, read: B, favorite: B, pinned: B, "by-me": B, "read-status": S, visual: B, archived: B, limit: S },
    help: [...FILTERS, ["--visual", "only what pictures show, in words: a link's preview picture, a saved image or screenshot"], ["--limit <n>", "how many results, 1 to 25 (default 10)"]],
  },
  {
    name: "ask",
    usage: "mydrops ask <question> [--category --project --tag --kind --after --before --favorite --pinned --by-me --visual --limit --max-chars]",
    summary: "the passages of your library that answer a question, best first, each with its link; you or your AI write the answer",
    examples: ['mydrops ask "What did we decide about pricing?"', 'mydrops ask "How did Linear rebuild its sidebar?" --limit 3 --json'],
    options: { ...json, category: S, project: S, tag: S, kind: S, after: S, before: S, favorite: B, pinned: B, "by-me": B, visual: B, limit: S, "max-chars": S },
    help: [
      ...FILTERS.filter(([f]) => !/^--(unread|color|source|read-status)/.test(f)),
      ["--visual", "only what pictures show, in words: a link's preview picture, a saved image or screenshot"],
      ["--limit <n>", "how many passages, 1 to 20 (default 8)"],
      ["--max-chars <n>", "how much text in all, 1,000 to 40,000 characters (default 12,000)"],
    ],
  },
  {
    name: "ls",
    usage: "mydrops ls [--category --project --tag --kind --color --source --platform --favorite --pinned --by-me --read-status --batch --after --before --unread --changed-since --role --sort --limit --cursor]",
    summary: "list drops, newest first, a page at a time; --changed-since lists what is new since your last look",
    examples: ["mydrops ls --category design --limit 20", "mydrops ls --unread --json", "mydrops ls --changed-since 2026-12-01T09:00:00Z --json"],
    options: { ...json, category: S, project: S, tag: S, kind: S, color: M, source: M, platform: S, favorite: B, pinned: B, "by-me": B, "read-status": S, batch: S, archived: B, after: S, before: S, unread: B, read: B, "changed-since": S, url: S, "group-by": S, "per-group": S, role: S, sort: S, limit: S, cursor: S },
    help: [
      ...FILTERS,
      ["--platform <name>", "only drops from this site, for example x or youtube"],
      ["--batch <id>", "only the drops saved together with it (a card's batch id), in the order they came"],
      ["--changed-since <time>", "only drops saved or whose content changed after this day or time (MyDrops reading a page again doesn't count); each answer ends with the time to pass next"],
      ["--url <link>", "the drop that holds this link, if the library has it (tracking parameters don't matter)"],
      ["--group-by <how>", "group the drops: topic, category, tag, day or domain, each with a count and its newest"],
      ["--per-group <n>", "with --group-by: how many drops to show per group, 1 to 10"],
      ["--role <role>", "only the person's guidance for AI apps: skill, instruction or any"],
      ["--sort <order>", "saved_desc (default; saved_asc with --batch), saved_asc or updated_desc"],
      ["--limit <n>", "how many drops, 1 to 50 (default 20)"],
      ["--cursor <cursor>", "the next page, from the last answer"],
    ],
  },
  {
    name: "digest",
    usage: "mydrops digest [--period day|week|month] [--after <date> --before <date>] [--per-group <n>]",
    summary: "what you saved in a day, a week or a month, grouped into themes",
    examples: ["mydrops digest", "mydrops digest --period month --per-group 3", "mydrops digest --after 2026-12-01 --before 2026-12-08"],
    options: { ...json, period: S, after: S, before: S, "per-group": S },
    help: [
      ["--period <p>", "day, week (default) or month (30 days), up to now"],
      ["--after <date>", "or your own range: from this day, YYYY-MM-DD"],
      ["--before <date>", "up to this day, not including it"],
      ["--per-group <n>", "how many newest drops to show per theme, 1 to 10 (default 5)"],
    ],
  },
  {
    name: "resurface",
    usage: "mydrops resurface",
    summary: "old saves worth bringing back today, each with why: never opened, a year ago this week, or like something you just saved",
    examples: ["mydrops resurface", "mydrops resurface --json"],
    options: { ...json },
    help: [],
  },
  {
    name: "get",
    usage: "mydrops get <id> [--from <n>] [--revision <n>] [--raw] [--mark-read]",
    summary: "read one drop in full: its text, properties and where it came from",
    examples: ["mydrops get 4f0c2a", "mydrops get 4f0c2a --from 3", "mydrops get 4f0c2a --revision 2 --raw"],
    options: { ...json, from: S, revision: S, raw: B, "mark-read": B },
    help: [
      ["--from <n>", "read on in a long file: the next_from the last answer gave, unchanged"],
      ["--revision <n>", "the drop as it was at this revision (mydrops log lists them)"],
      ["--raw", "the exact text you can edit and push back, with secrets shown as [hidden: … #n]"],
      ["--mark-read", "mark it read too (reading it here leaves it unread otherwise)"],
    ],
  },
  {
    name: "related",
    usage: "mydrops related <id> [--limit <n>]",
    summary: "drops like this one, by meaning, nearest first",
    examples: ["mydrops related 4f0c2a", "mydrops related 4f0c2a --limit 3 --json"],
    options: { ...json, limit: S },
    help: [["--limit <n>", "how many drops, 1 to 20 (default 8)"]],
  },
  {
    name: "save",
    usage: "mydrops save [<url>] [--text <text> | --text-file <path> | --file <path>] [--title --note --category --project --tag ...]",
    summary: "save a link, a note, research text or a file, filed into a category and project",
    examples: [
      "mydrops save https://example.com/article --project Research",
      'mydrops save --text "Call the printer on Monday" --title "Printer"',
      "mydrops save --text-file notes.md --category research --tag pricing --tag q1",
      "mydrops save --file deck.pdf --project Redesign",
    ],
    options: { ...json, text: S, "text-file": S, file: S, title: S, note: S, category: S, project: S, tag: M, "idempotency-key": S, replaces: S, "base-revision": S, "allow-shrink": B, "if-exists": S },
    help: [
      ["--text <text>", "save text: up to 100,000 characters is a note, longer is a Markdown file"],
      ["--text-file <path>", "save the text of this file"],
      ["--file <path>", "upload this file"],
      ["--title <title>", "the drop's title"],
      ["--note <note>", "a note on the drop"],
      ["--category <slug>", "one of the library's categories, by slug or name"],
      ["--project <name>", "a project by id or name; a new name creates it"],
      ["--tag <tag>", "a tag, repeatable"],
      ["--idempotency-key <key>", "8 to 255 characters; the same key again within 24 hours answers the first save, so a retry cannot save twice"],
      ["--if-exists <what>", "for a link the library has: return (default) that drop, update its title and note, or new: a new note holding it"],
      ["--replaces <id>", "add this as a new revision of that drop instead of a second drop"],
      ["--base-revision <n>", "with --replaces: refuse if the drop moved past this revision"],
      ["--allow-shrink", "with --replaces: send it even when it cuts a long text to under half"],
    ],
  },
  {
    name: "update",
    usage: "mydrops update <id...> [--title --note --category ... --add-tag ... --remove-tag ... --add-to-project --remove-from-project --favorite/--no-favorite --pin/--unpin --read/--unread --color/--clear-color]",
    summary: "rename, note, recategorize, tag, move, favorite, pin, mark read or color drops",
    examples: ["mydrops update 4f0c2a --title \"Linear's sidebar\" --add-tag sidebar", "mydrops update 4f0c2a 9b1d3e --add-to-project 9a1e --pin"],
    options: {
      ...json,
      title: S,
      note: S,
      category: M,
      "add-tag": M,
      "remove-tag": M,
      "add-to-project": S,
      "remove-from-project": S,
      favorite: B,
      "no-favorite": B,
      archive: B,
      unarchive: B,
      pin: B,
      unpin: B,
      read: B,
      unread: B,
      color: S,
      "clear-color": B,
      "idempotency-key": S,
    },
    help: [
      ["--title <title>", "a new title (one drop only)"],
      ["--note <note>", "a new note (one drop only)"],
      ["--category <slug>", "the drop's categories, repeatable; replaces the ones it has"],
      ["--add-tag <tag>", "add a tag, repeatable"],
      ["--remove-tag <tag>", "remove a tag, repeatable"],
      ["--add-to-project <id>", "add to a project"],
      ["--remove-from-project <id>", "take out of a project"],
      ["--favorite, --no-favorite", "favorite or not"],
      ["--pin, --unpin", "pin or unpin"],
      ["--read, --unread", "mark read, or unread again"],
      ["--color <name>", "a row color: a preset such as red or blue, or your own by name"],
      ["--clear-color", "take the row color off"],
      ["--idempotency-key <key>", "8 to 255 characters, so a retry cannot apply the change twice"],
    ],
  },
  { name: "trash", usage: "mydrops trash <id...>", summary: "move drops to the Trash, where they can be restored for as long as your plan keeps them (100 ids a call; more go in batches)", examples: ["mydrops trash 4f0c2a 9b1d3e"], options: { ...json }, help: [] },
  {
    name: "restore",
    usage: "mydrops restore <id...> | restore <id> --revision <n> [-m <message>]",
    summary: "bring drops back from the Trash; with --revision, bring back an older revision of one drop as a new revision",
    examples: ["mydrops restore 4f0c2a", 'mydrops restore 4f0c2a --revision 2 -m "Back to the short version"'],
    options: { ...json, revision: S, message: { type: "string", short: "m" } },
    help: [
      ["--revision <n>", "the revision to bring back (mydrops log lists them); nothing is lost, it becomes the newest"],
      ["-m, --message <text>", "why, as a commit message says it"],
    ],
  },
  {
    name: "projects",
    usage: "mydrops projects | projects create <name> | projects rename <id> <name> | projects delete <id>",
    summary: "list, create, rename or delete projects (deleting a project keeps its drops)",
    examples: ["mydrops projects", 'mydrops projects create "Q1 research"', "mydrops projects rename 9a1e Redesign", "mydrops projects delete 9a1e"],
    options: { ...json },
    help: [],
  },
  {
    name: "categories",
    usage: "mydrops categories | categories create <name> [--description] | categories update <slug> [--name --description] | categories delete <slug>",
    summary: "list, create, change or delete categories (a deleted category's drops move to Other)",
    examples: ["mydrops categories", 'mydrops categories create Recipes --description "Cooking and baking"', "mydrops categories update recipes --name Cooking", "mydrops categories delete recipes"],
    options: { ...json, name: S, description: S, "auto-archive": B, "no-auto-archive": B },
    help: [
      ["--name <name>", "a new name (update)"],
      ["--description <text>", "what belongs in it: MyDrops reads it when it files a drop"],
    ],
  },
  {
    name: "colors",
    usage: "mydrops colors | colors create <name> --hex <#rrggbb>",
    summary: "list the row colors drops can wear (the presets and your own), or make one of your own",
    examples: ["mydrops colors", 'mydrops colors create "Client work" --hex "#3366ff"'],
    options: { ...json, hex: S },
    help: [["--hex <#rrggbb>", "the new color (create)"]],
  },
  { name: "views", usage: "mydrops views", summary: "your saved views, each with the mydrops ls flags that open it", examples: ["mydrops views", "mydrops views --json"], options: { ...json }, help: [] },
  {
    name: "pull",
    usage: "mydrops pull <id> [<file>] [--merge | --force]",
    summary: "write a note's or a text file's text to a file you can edit, and remember its revision (in .mydrops.json beside it)",
    examples: ["mydrops pull 4f0c2a SKILL.md", "mydrops pull 4f0c2a SKILL.md --merge"],
    options: { ...json, merge: B, force: B },
    help: [
      ["<file>", "where to write it; by default the drop's file name, or its title with .md"],
      ["--merge", "the drop changed and so did your file: merge both, marking lines both changed"],
      ["--force", "overwrite your file's changes with the drop's text"],
    ],
  },
  {
    name: "push",
    usage: 'mydrops push [<file>...] [-m <message>] [--title <title>]',
    summary: "send pulled files back as a new revision; refused if the drop changed since your pull",
    examples: ['mydrops push SKILL.md -m "Add the release step"', 'mydrops push -m "Weekly update"'],
    options: { ...json, message: { type: "string", short: "m" }, title: S, "allow-shrink": B },
    help: [
      ["<file>", "the files to push; by default every pulled file in this folder that changed"],
      ["-m, --message <text>", "what changed, as a commit message says it (up to 200 characters)"],
      ["--title <title>", "a new title for the drop too"],
      ["--allow-shrink", "send it even when it cuts a long text to under half (MyDrops refuses that otherwise)"],
    ],
  },
  {
    name: "log",
    usage: "mydrops log <id|file> [--limit <n>] [--cursor <cursor>]",
    summary: "a drop's revisions, newest first: who changed it, when, why and what",
    examples: ["mydrops log 4f0c2a", "mydrops log SKILL.md --limit 5"],
    options: { ...json, limit: S, cursor: S },
    help: [
      ["--limit <n>", "how many revisions, 1 to 50 (default 20)"],
      ["--cursor <cursor>", "the next page, from the last answer"],
    ],
  },
  {
    name: "diff",
    usage: "mydrops diff <file> | diff <id|file> <revision> [<revision>]",
    summary: "what changed: your file since the pull, a revision against the latest, or two revisions",
    examples: ["mydrops diff SKILL.md", "mydrops diff 4f0c2a 3", "mydrops diff 4f0c2a 3 5"],
    options: {},
    help: [],
  },
  {
    name: "skill",
    usage: "mydrops skill export <id> [<dir>] [--force]",
    summary: "write a skill as its folder (<name>/SKILL.md and its files), or an instruction as one .md file",
    examples: ["mydrops skill export 4f0c2a", "mydrops skill export 4f0c2a ~/.claude/skills"],
    options: { ...json, force: B },
    help: [
      ["<dir>", "where to write it; by default this folder"],
      ["--force", "replace the files already there"],
    ],
  },
];

export const commandSpec = (name: string) => COMMANDS.find((c) => c.name === name);

export interface Filing {
  title?: string;
  note?: string;
  category?: string;
  project?: string;
  tags?: string[];
  /** A drop this save becomes a new revision of. */
  replaces?: string;
  base_revision?: number;
  /** With replaces: the server's sha256 of the text it replaces (the CLI reads it). */
  base_sha256?: string;
  /** With replaces: cut a long text to under half on purpose. */
  allow_shrink?: boolean;
  /** For a link the library has: return (default), update or new. */
  if_exists?: "return" | "update" | "new";
}

/**
 * Archive was removed from MyDrops (07/12/2026). Its flags are still taken, as the API still takes
 * its retired inputs, so no script breaks. They are in no help, they are never sent, and `main`
 * prints ARCHIVE_FIX once on stderr, whichever were used.
 */
export const ARCHIVE_FLAGS = ["archived", "archive", "unarchive", "auto-archive", "no-auto-archive"] as const;

/** What an old Archive flag prints, once, whichever were used: the next step instead of Archive. */
export const ARCHIVE_FIX = "Fix: Archive no longer exists. Use `mydrops trash` (or delete) instead.";

function ignoredOf(values: Record<string, unknown>): { ignored?: string[] } {
  const used = ARCHIVE_FLAGS.filter((f) => values[f] === true).map((f) => `--${f}`);
  return used.length ? { ignored: used } : {};
}

export type Parsed =
  | { cmd: "help"; topic?: CommandSpec }
  | { cmd: "version" }
  | { cmd: "init"; key: boolean; project: boolean; skills: boolean; mcp: boolean; agents: string[]; skillsFrom?: string }
  | { cmd: "login"; key: boolean }
  | { cmd: "logout" }
  | { cmd: "whoami"; json: boolean }
  | { cmd: "resurface"; json: boolean }
  | { cmd: "ask"; json: boolean; query: Query }
  | { cmd: "context"; json: boolean; task: string; limit?: number }
  | { cmd: "profile"; json: boolean }
  | { cmd: "library"; json: boolean }
  | { cmd: "search"; json: boolean; query: Query; ignored?: string[] }
  | { cmd: "ls"; json: boolean; query: Query; ignored?: string[] }
  | { cmd: "get"; json: boolean; id: string; from?: number; revision?: number; raw?: boolean; markRead?: boolean }
  | { cmd: "digest"; json: boolean; query: Query }
  | { cmd: "revision-restore"; json: boolean; id: string; revision: number; message?: string }
  | { cmd: "pull"; json: boolean; id: string; file?: string; merge: boolean; force: boolean }
  | { cmd: "push"; json: boolean; files: string[]; message?: string; title?: string; allowShrink?: boolean }
  | { cmd: "log"; json: boolean; target: string; limit?: number; cursor?: string }
  | { cmd: "diff"; json: boolean; target: string; from?: number; to?: number }
  | { cmd: "skill-export"; json: boolean; id: string; dir?: string; force: boolean }
  | { cmd: "related"; json: boolean; id: string; limit?: number }
  | { cmd: "colors"; json: boolean; action: "list" | "create"; name?: string; hex?: string }
  | { cmd: "views"; json: boolean }
  | { cmd: "save"; json: boolean; url?: string; text?: string; textFile?: string; file?: string; filing: Filing; idempotencyKey?: string }
  | { cmd: "update"; json: boolean; ids: string[]; patch: Record<string, unknown>; idempotencyKey?: string; ignored?: string[] }
  | { cmd: "trash" | "restore"; json: boolean; ids: string[] }
  | { cmd: "projects"; json: boolean; action: "list" | "create" | "rename" | "delete"; id?: string; name?: string }
  | { cmd: "categories"; json: boolean; action: "list" | "create" | "update" | "delete"; slug?: string; body?: Record<string, unknown>; ignored?: string[] };

/** Options people reach for that this CLI names otherwise, with what each one means. */
const NEAR: Record<string, [string, string][]> = {
  since: [["after", "saved on or after"], ["changed-since", "saved or changed since"]],
  until: [["before", "saved before"]],
  from: [["after", "saved on or after"]],
  to: [["before", "saved before"]],
  tags: [["tag", "a tag; repeat it for more"]],
  categories: [["category", "a category, by slug or name"]],
  query: [["", "the words go after the command: mydrops search <words>"]],
  page: [["cursor", "the next page, from the last answer"]],
  max: [["limit", "how many"]],
  n: [["limit", "how many"]],
};

/** An unknown option, said with the ones it may have meant. */
function unknownOption(spec: CommandSpec, flag: string): UsageError {
  const name = flag.replace(/^-+/, "").split("=")[0]!.toLowerCase();
  const near = (NEAR[name] ?? []).filter(([o]) => o === "" || o in spec.options);
  const close = Object.keys(spec.options).filter((o) => o !== name && name.length > 2 && (o.includes(name) || name.includes(o)) && !near.some(([n]) => n === o));
  const ideas = [...near.map(([o, what]) => (o ? `--${o} (${what})` : what)), ...close.map((o) => `--${o}`)];
  return new UsageError(
    ideas.length
      ? `Unknown option --${name} for ${spec.name}. Did you mean ${ideas.join(" or ")}? Usage: ${spec.usage}`
      : `Unknown option --${name} for ${spec.name}. See mydrops ${spec.name} --help.`,
  );
}

function parse(spec: CommandSpec, argv: string[]) {
  try {
    return parseArgs({ args: argv, options: spec.options, allowPositionals: true, strict: true });
  } catch (e) {
    const unknown = (e as { code?: string }).code === "ERR_PARSE_ARGS_UNKNOWN_OPTION" ? (e as Error).message.match(/'(-[^']+)'/)?.[1] : undefined;
    if (unknown) throw unknownOption(spec, unknown);
    const msg = (e as Error).message.replace(/^TypeError \[[A-Z_]+\]: /, "");
    throw new UsageError(`${msg} Usage: ${spec.usage}`);
  }
}

function day(name: string, v: unknown): string | undefined {
  if (v === undefined) return undefined;
  const s = String(v);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
  if (!d || d.toISOString().slice(0, 10) !== s) throw new UsageError(`--${name} takes a date as YYYY-MM-DD, for example 2026-12-01.`);
  return s;
}

/** A day (YYYY-MM-DD) or a full ISO 8601 time with its offset, as the API takes. */
function when(name: string, v: unknown): string | undefined {
  if (v === undefined) return undefined;
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return day(name, s);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(s) && !Number.isNaN(Date.parse(s))) return s;
  throw new UsageError(`--${name} takes a day as YYYY-MM-DD, or a time as 2026-12-01T09:00:00Z.`);
}

/** --group-by and --per-group, as list_drops takes them. */
function groupBy(values: Record<string, unknown>): { group_by?: string; per_group?: number } {
  const by = str(values["group-by"])?.trim().toLowerCase();
  const per = whole("per-group", values["per-group"], 1);
  if (by !== undefined && !["topic", "category", "tag", "day", "domain"].includes(by)) throw new UsageError(`--group-by takes topic, category, tag, day or domain (got "${by}").`);
  if (per !== undefined && by === undefined) throw new UsageError("--per-group goes with --group-by.");
  return { ...(by ? { group_by: by } : {}), ...(per !== undefined ? { per_group: per } : {}) };
}

/** --role, as list_drops takes it. */
function roleOf(values: Record<string, unknown>): { role?: string } {
  const role = str(values.role)?.trim().toLowerCase();
  if (role === undefined) return {};
  if (!["skill", "instruction", "any"].includes(role)) throw new UsageError(`--role takes skill, instruction or any (got "${role}").`);
  return { role };
}

/** --unread or --read, as the API's unread filter. */
function unreadOf(values: Record<string, unknown>): { unread?: boolean } {
  const unread = both(values, "unread", "read");
  return unread === undefined ? {} : { unread };
}

/** --favorite, --pinned and --by-me: only the drops that have it. */
function marksOf(values: Record<string, unknown>): { favorite?: true; pinned?: true; by_me?: true } {
  return {
    ...(values.favorite === true ? { favorite: true as const } : {}),
    ...(values.pinned === true ? { pinned: true as const } : {}),
    ...(values["by-me"] === true ? { by_me: true as const } : {}),
  };
}

const READ_STATUSES = ["pending", "full", "partial", "paywalled", "redirected", "parked", "failed"];

function readStatusOf(values: Record<string, unknown>): { read_status?: string } {
  const s = typeof values["read-status"] === "string" ? values["read-status"].trim().toLowerCase() : undefined;
  if (s === undefined) return {};
  if (!READ_STATUSES.includes(s)) throw new UsageError(`--read-status takes ${READ_STATUSES.join(", ")} (got "${s}").`);
  return { read_status: s };
}

function whole(name: string, v: unknown, min: number): number | undefined {
  if (v === undefined) return undefined;
  const s = String(v);
  if (!/^\d+$/.test(s) || Number(s) < min) throw new UsageError(`--${name} takes a whole number, ${min} or more.`);
  return Number(s);
}

const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const list = (v: unknown) => (Array.isArray(v) ? (v as string[]).map((x) => x.trim()).filter(Boolean) : []);

/** Row colors (or sources) to filter by, any of them: one value, or several joined with commas as the API takes them. */
function colorFilter(v: unknown): string | undefined {
  const names = (Array.isArray(v) ? v : v === undefined ? [] : [v]).map((x) => String(x).trim()).filter(Boolean);
  return names.length ? names.join(",") : undefined;
}

function both(values: Record<string, unknown>, on: string, off: string): boolean | undefined {
  if (values[on] === true && values[off] === true) throw new UsageError(`Use --${on} or --${off}, not both.`);
  return values[on] === true ? true : values[off] === true ? false : undefined;
}

function ids(spec: CommandSpec, positionals: string[], max = Infinity): string[] {
  const out = [...new Set(positionals.map((p) => p.trim()).filter(Boolean))];
  if (!out.length) throw new UsageError(`${spec.name} needs at least one drop id. Usage: ${spec.usage}`);
  if (out.length > max) throw new UsageError(`${spec.name} takes at most ${max} ids at a time.`);
  return out;
}

function idemKey(v: unknown): { idempotencyKey?: string } {
  if (v === undefined) return {};
  const s = String(v);
  if (s.length < 8 || s.length > 255 || /\s/.test(s)) throw new UsageError("--idempotency-key takes 8 to 255 characters, with no spaces.");
  return { idempotencyKey: s };
}

const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s);

const IF_EXISTS = ["return", "update", "new"] as const;

function ifExists(v: unknown): { if_exists?: (typeof IF_EXISTS)[number] } {
  if (v === undefined) return {};
  const s = String(v).trim().toLowerCase();
  if (!(IF_EXISTS as readonly string[]).includes(s)) throw new UsageError(`--if-exists takes return, update or new (got "${String(v)}").`);
  return { if_exists: s as (typeof IF_EXISTS)[number] };
}

export function parseCli(argv: string[]): Parsed {
  const [first, ...rest] = argv;
  if (first === undefined || first === "--help" || first === "-h") return { cmd: "help" };
  if (first === "help") {
    if (!rest[0]) return { cmd: "help" };
    const topic = commandSpec(rest[0]);
    if (!topic) throw new UsageError(`Unknown command "${rest[0]}". Run mydrops --help.`);
    return { cmd: "help", topic };
  }
  if (first === "--version" || first === "-v" || first === "version") return { cmd: "version" };
  const spec = commandSpec(first);
  if (!spec) throw new UsageError(`Unknown command "${first}". Run mydrops --help.`);
  if (rest.includes("--help") || rest.includes("-h")) return { cmd: "help", topic: spec };
  const { values, positionals } = parse(spec, rest);
  const asJson = values.json === true;
  const none = () => {
    if (positionals.length) throw new UsageError(`${spec.name} takes no ${positionals.length === 1 ? "argument" : "arguments"} (got "${positionals.join(" ")}"). Usage: ${spec.usage}`);
  };

  switch (spec.name) {
    case "init": {
      none();
      const agents = list(values.agent);
      const unknown = agents.filter((a) => !AGENT_IDS.includes(a));
      if (unknown.length) throw new UsageError(`Unknown agent "${unknown[0]}". Agents: ${AGENT_IDS.join(", ")}.`);
      return {
        cmd: "init",
        key: values.key === true,
        project: values.project === true,
        skills: values["no-skills"] !== true,
        mcp: values["no-mcp"] !== true,
        agents: [...new Set(agents)],
        ...(str(values["skills-from"]) ? { skillsFrom: str(values["skills-from"]) } : {}),
      };
    }
    case "login":
      none();
      return { cmd: "login", key: values.key === true };
    case "logout":
      none();
      return { cmd: "logout" };
    case "whoami":
    case "profile":
    case "library":
    case "resurface":
      none();
      return { cmd: spec.name, json: asJson };
    case "search": {
      const q = positionals.join(" ").trim();
      if (!q) throw new UsageError(`search needs what to look for. Usage: ${spec.usage}`);
      return {
        cmd: "search",
        json: asJson,
        query: {
          q,
          category: str(values.category),
          project: str(values.project),
          tag: str(values.tag),
          kind: str(values.kind),
          color: colorFilter(values.color),
          source: colorFilter(values.source),
          saved_after: when("after", values.after),
          saved_before: when("before", values.before),
          limit: whole("limit", values.limit, 1),
          ...unreadOf(values),
          ...marksOf(values),
          ...readStatusOf(values),
          ...(values.visual === true ? { where: "visual" } : {}),
        },
        ...ignoredOf(values),
      };
    }
    case "ask": {
      const question = positionals.join(" ").trim();
      if (!question) throw new UsageError(`ask needs a question. Usage: ${spec.usage}`);
      const maxChars = whole("max-chars", values["max-chars"], 1000);
      return {
        cmd: "ask",
        json: asJson,
        query: {
          q: question,
          category: str(values.category),
          project: str(values.project),
          tag: str(values.tag),
          kind: str(values.kind),
          saved_after: when("after", values.after),
          saved_before: when("before", values.before),
          limit: whole("limit", values.limit, 1),
          ...(maxChars !== undefined ? { max_chars: maxChars } : {}),
          ...marksOf(values),
          ...(values.visual === true ? { where: "visual" } : {}),
        },
      };
    }
    case "context": {
      const task = positionals.join(" ").trim();
      if (!task) throw new UsageError(`context needs the task, in your words. Usage: ${spec.usage}`);
      const limit = whole("limit", values.limit, 1);
      return { cmd: "context", json: asJson, task, ...(limit !== undefined ? { limit } : {}) };
    }
    case "ls":
      none();
      return {
        cmd: "ls",
        json: asJson,
        query: {
          category: str(values.category),
          project: str(values.project),
          tag: str(values.tag),
          kind: str(values.kind),
          color: colorFilter(values.color),
          source: colorFilter(values.source),
          platform: str(values.platform),
          saved_after: when("after", values.after),
          saved_before: when("before", values.before),
          sort: str(values.sort),
          limit: whole("limit", values.limit, 1),
          cursor: str(values.cursor),
          ...(str(values.url) ? { url: str(values.url) } : {}),
          ...groupBy(values),
          ...roleOf(values),
          ...unreadOf(values),
          ...marksOf(values),
          ...readStatusOf(values),
          ...(str(values.batch) ? { batch_id: str(values.batch) } : {}),
          ...(values["changed-since"] !== undefined ? { changed_since: when("changed-since", values["changed-since"]) } : {}),
        },
        ...ignoredOf(values),
      };
    case "get": {
      if (positionals.length !== 1) throw new UsageError(`get takes one drop id. Usage: ${spec.usage}`);
      const from = whole("from", values.from, 0);
      const revision = whole("revision", values.revision, 1);
      return {
        cmd: "get",
        json: asJson,
        id: positionals[0]!,
        ...(from !== undefined ? { from } : {}),
        ...(revision !== undefined ? { revision } : {}),
        ...(values.raw === true ? { raw: true } : {}),
        ...(values["mark-read"] === true ? { markRead: true } : {}),
      };
    }
    case "digest": {
      none();
      const period = str(values.period)?.trim().toLowerCase();
      if (period !== undefined && !["day", "week", "month"].includes(period)) throw new UsageError(`--period takes day, week or month (got "${period}").`);
      const perGroup = whole("per-group", values["per-group"], 1);
      return {
        cmd: "digest",
        json: asJson,
        query: {
          ...(period ? { period } : {}),
          ...(values.after !== undefined ? { saved_after: when("after", values.after) } : {}),
          ...(values.before !== undefined ? { saved_before: when("before", values.before) } : {}),
          ...(perGroup !== undefined ? { per_group: perGroup } : {}),
        },
      };
    }
    case "related": {
      if (positionals.length !== 1) throw new UsageError(`related takes one drop id. Usage: ${spec.usage}`);
      const limit = whole("limit", values.limit, 1);
      return { cmd: "related", json: asJson, id: positionals[0]!, ...(limit !== undefined ? { limit } : {}) };
    }
    case "colors": {
      const [action, ...args] = positionals;
      if (action === undefined) return { cmd: "colors", json: asJson, action: "list" };
      if (action === "create") {
        const name = args.join(" ").trim();
        const hex = str(values.hex)?.trim();
        if (!name || !hex) throw new UsageError('colors create needs a name and --hex, for example: mydrops colors create "Client work" --hex "#3366ff"');
        if (!/^#[0-9a-fA-F]{6}$/.test(hex)) throw new UsageError(`--hex takes a color as #rrggbb, for example #3366ff (got "${hex}").`);
        return { cmd: "colors", json: asJson, action, name, hex };
      }
      throw new UsageError(`Unknown colors action "${action}". Usage: ${spec.usage}`);
    }
    case "views":
      none();
      return { cmd: "views", json: asJson };
    case "save": {
      if (positionals.length > 1) throw new UsageError(`save takes one link at a time. Usage: ${spec.usage}`);
      const url = positionals[0]?.trim();
      if (url !== undefined && !isUrl(url)) throw new UsageError(`"${url}" is not a link (https://...). To save text, use --text.`);
      const text = str(values.text);
      const textFile = str(values["text-file"]);
      const file = str(values.file);
      const sources = [text !== undefined, textFile !== undefined, file !== undefined].filter(Boolean).length;
      if (sources > 1) throw new UsageError("Use one of --text, --text-file or --file.");
      if (file !== undefined && url) throw new UsageError("Save a link or a file, not both.");
      if (!url && !sources) throw new UsageError(`save needs a link, --text, --text-file or --file. Usage: ${spec.usage}`);
      if (text !== undefined && !text.trim()) throw new UsageError("--text is empty.");
      const tags = list(values.tag);
      if (tags.length > 20) throw new UsageError("A drop takes at most 20 tags.");
      const filing: Filing = {
        ...(str(values.title) ? { title: str(values.title) } : {}),
        ...(str(values.note) ? { note: str(values.note) } : {}),
        ...(str(values.category) ? { category: str(values.category) } : {}),
        ...(str(values.project) ? { project: str(values.project) } : {}),
        ...(tags.length ? { tags } : {}),
        ...(str(values.replaces) ? { replaces: str(values.replaces) } : {}),
        ...ifExists(values["if-exists"]),
        ...(values["base-revision"] !== undefined ? { base_revision: whole("base-revision", values["base-revision"], 1) } : {}),
      };
      if (filing.base_revision !== undefined && !filing.replaces) throw new UsageError("--base-revision goes with --replaces <id>: the drop this save becomes a new revision of.");
      if (values["allow-shrink"] === true) {
        if (!filing.replaces) throw new UsageError("--allow-shrink goes with --replaces <id>: it lets a new revision cut a long text to under half.");
        filing.allow_shrink = true;
      }
      return { cmd: "save", json: asJson, ...(url ? { url } : {}), ...(text !== undefined ? { text } : {}), ...(textFile ? { textFile } : {}), ...(file ? { file } : {}), filing, ...idemKey(values["idempotency-key"]) };
    }
    case "update": {
      const list_ = ids(spec, positionals, 100);
      const patch: Record<string, unknown> = {};
      if (values.title !== undefined) patch.title = values.title;
      if (values.note !== undefined) patch.note = values.note;
      if ((patch.title !== undefined || patch.note !== undefined) && list_.length > 1) throw new UsageError("--title and --note change one drop at a time.");
      const cats = list(values.category);
      if (cats.length) patch.categories = cats;
      const add = list(values["add-tag"]);
      const remove = list(values["remove-tag"]);
      if (add.length) patch.add_tags = add;
      if (remove.length) patch.remove_tags = remove;
      if (str(values["add-to-project"])) patch.add_to_project = str(values["add-to-project"]);
      if (str(values["remove-from-project"])) patch.remove_from_project = str(values["remove-from-project"]);
      const favorite = both(values, "favorite", "no-favorite");
      both(values, "archive", "unarchive");
      const pinned = both(values, "pin", "unpin");
      if (favorite !== undefined) patch.favorite = favorite;
      if (pinned !== undefined) patch.pinned = pinned;
      const read = both(values, "read", "unread");
      if (read !== undefined) patch.unread = !read;
      const color = str(values.color);
      if (color !== undefined && values["clear-color"] === true) throw new UsageError("Use --color or --clear-color, not both.");
      if (color !== undefined) patch.color = color;
      else if (values["clear-color"] === true) patch.color = null;
      const ignored = ignoredOf(values);
      if (!Object.keys(patch).length && !ignored.ignored) throw new UsageError(`update needs at least one change. Usage: ${spec.usage}`);
      return { cmd: "update", json: asJson, ids: list_, patch, ...idemKey(values["idempotency-key"]), ...ignored };
    }
    case "restore": {
      if (values.revision !== undefined) {
        const list_ = ids(spec, positionals);
        if (list_.length !== 1) throw new UsageError(`--revision restores one drop at a time: mydrops restore <id> --revision <n>`);
        const message = str(values.message);
        return { cmd: "revision-restore", json: asJson, id: list_[0]!, revision: whole("revision", values.revision, 1)!, ...(message ? { message } : {}) };
      }
      return { cmd: "restore", json: asJson, ids: ids(spec, positionals) };
    }
    case "trash":
      return { cmd: spec.name, json: asJson, ids: ids(spec, positionals) };
    case "pull": {
      if (positionals.length < 1 || positionals.length > 2) throw new UsageError(`pull takes a drop id and, if you like, a file. Usage: ${spec.usage}`);
      if (values.merge === true && values.force === true) throw new UsageError("Use --merge to keep your changes and the drop's, or --force to drop yours, not both.");
      return { cmd: "pull", json: asJson, id: positionals[0]!, ...(positionals[1] ? { file: positionals[1] } : {}), merge: values.merge === true, force: values.force === true };
    }
    case "push": {
      const message = str(values.message);
      const title = str(values.title);
      return { cmd: "push", json: asJson, files: positionals, ...(message ? { message } : {}), ...(title ? { title } : {}), ...(values["allow-shrink"] === true ? { allowShrink: true } : {}) };
    }
    case "log": {
      if (positionals.length !== 1) throw new UsageError(`log takes one drop id or pulled file. Usage: ${spec.usage}`);
      const limit = whole("limit", values.limit, 1);
      const cursor = str(values.cursor);
      return { cmd: "log", json: asJson, target: positionals[0]!, ...(limit !== undefined ? { limit } : {}), ...(cursor ? { cursor } : {}) };
    }
    case "diff": {
      if (positionals.length < 1 || positionals.length > 3) throw new UsageError(`diff takes a pulled file, or a drop id or file and one or two revisions. Usage: ${spec.usage}`);
      const [target, a, b] = positionals;
      const from = whole("revision", a, 1);
      const to = whole("revision", b, 1);
      return { cmd: "diff", json: false, target: target!, ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}) };
    }
    case "skill": {
      if (positionals[0] !== "export" || positionals.length < 2 || positionals.length > 3) throw new UsageError(`Usage: ${spec.usage}`);
      return { cmd: "skill-export", json: asJson, id: positionals[1]!, ...(positionals[2] ? { dir: positionals[2] } : {}), force: values.force === true };
    }
    case "projects": {
      const [action, ...args] = positionals;
      if (action === undefined) return { cmd: "projects", json: asJson, action: "list" };
      if (action === "create") {
        const name = args.join(" ").trim();
        if (!name) throw new UsageError('projects create needs a name, for example: mydrops projects create "Q1 research"');
        return { cmd: "projects", json: asJson, action, name };
      }
      if (action === "rename") {
        const [id, ...words] = args;
        const name = words.join(" ").trim();
        if (!id || !name) throw new UsageError("projects rename needs the project's id and its new name: mydrops projects rename <id> <name>");
        return { cmd: "projects", json: asJson, action, id, name };
      }
      if (action === "delete") {
        if (args.length !== 1) throw new UsageError("projects delete takes one project id: mydrops projects delete <id>");
        return { cmd: "projects", json: asJson, action, id: args[0] };
      }
      throw new UsageError(`Unknown projects action "${action}". Usage: ${spec.usage}`);
    }
    case "categories": {
      const [action, ...args] = positionals;
      both(values, "auto-archive", "no-auto-archive");
      const ignored = ignoredOf(values);
      const description = str(values.description);
      if (action === undefined) return { cmd: "categories", json: asJson, action: "list" };
      if (action === "create") {
        const name = args.join(" ").trim();
        if (!name) throw new UsageError('categories create needs a name, for example: mydrops categories create Recipes --description "Cooking and baking"');
        return { cmd: "categories", json: asJson, action, body: { name, ...(description !== undefined ? { description } : {}) }, ...ignored };
      }
      if (action === "update") {
        if (args.length !== 1) throw new UsageError("categories update takes one category slug: mydrops categories update <slug> [--name --description]");
        const body: Record<string, unknown> = {};
        if (str(values.name)) body.name = str(values.name);
        if (description !== undefined) body.description = description;
        if (!Object.keys(body).length) throw new UsageError("categories update needs --name or --description.");
        return { cmd: "categories", json: asJson, action, slug: args[0], body, ...ignored };
      }
      if (action === "delete") {
        if (args.length !== 1) throw new UsageError("categories delete takes one category slug: mydrops categories delete <slug>");
        return { cmd: "categories", json: asJson, action, slug: args[0] };
      }
      throw new UsageError(`Unknown categories action "${action}". Usage: ${spec.usage}`);
    }
  }
  throw new UsageError(`Unknown command "${first}". Run mydrops --help.`);
}
