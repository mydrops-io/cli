// The MyDrops tools as commands: each tool of the hosted MCP server (and of mydrops-mcp) and the
// command that calls it, with the flag or argument for each of the tool's inputs. test/cli/
// contract.test.ts holds this to the tool contract, so the CLI takes every input the tools take.

/** How one input of a tool is given on the command line. */
export type InputForm =
  /** One or more flags of the command, space-separated when they are alternatives. */
  | { flag: string }
  /** A positional argument, as the usage line names it. */
  | { arg: string }
  /** Another command does it. */
  | { command: string }
  /** Not on the command line, and why. */
  | { omitted: string };

export interface ToolCommand {
  /** The command, as `mydrops <command>` runs it. */
  command: string;
  inputs: Record<string, InputForm>;
}

const FILTERS = {
  category: { flag: "--category" },
  project: { flag: "--project" },
  tag: { flag: "--tag" },
  kind: { flag: "--kind" },
  color: { flag: "--color" },
  source: { flag: "--source" },
  saved_after: { flag: "--after" },
  saved_before: { flag: "--before" },
  unread: { flag: "--unread --read" },
  favorite: { flag: "--favorite" },
  pinned: { flag: "--pinned" },
  by_me: { flag: "--by-me" },
} as const satisfies Record<string, InputForm>;

const FROM_THE_FILE = { flag: "--file" } as const;

export const TOOL_COMMANDS: Readonly<Record<string, ToolCommand>> = {
  search: { command: "search", inputs: { query: { arg: "<query>" }, ...FILTERS, read_status: { flag: "--read-status" }, where: { flag: "--visual" }, limit: { flag: "--limit" } } },
  ask: {
    command: "ask",
    inputs: {
      question: { arg: "<question>" },
      category: FILTERS.category,
      project: FILTERS.project,
      tag: FILTERS.tag,
      kind: FILTERS.kind,
      saved_after: FILTERS.saved_after,
      saved_before: FILTERS.saved_before,
      favorite: FILTERS.favorite,
      pinned: FILTERS.pinned,
      by_me: FILTERS.by_me,
      where: { flag: "--visual" },
      limit: { flag: "--limit" },
      max_chars: { flag: "--max-chars" },
    },
  },
  fetch: { command: "get", inputs: { id: { arg: "<id>" }, from: { flag: "--from" }, revision: { flag: "--revision" }, raw: { flag: "--raw" }, mark_read: { flag: "--mark-read" } } },
  list_drops: {
    command: "ls",
    inputs: {
      ...FILTERS,
      read_status: { flag: "--read-status" },
      batch_id: { flag: "--batch" },
      platform: { flag: "--platform" },
      changed_since: { flag: "--changed-since" },
      url: { flag: "--url" },
      group_by: { flag: "--group-by" },
      per_group: { flag: "--per-group" },
      role: { flag: "--role" },
      sort: { flag: "--sort" },
      limit: { flag: "--limit" },
      cursor: { flag: "--cursor" },
    },
  },
  digest: {
    command: "digest",
    inputs: { period: { flag: "--period" }, saved_after: { flag: "--after" }, saved_before: { flag: "--before" }, per_group: { flag: "--per-group" } },
  },
  related: { command: "related", inputs: { id: { arg: "<id>" }, limit: { flag: "--limit" } } },
  get_context: { command: "context", inputs: { task: { arg: "<task>" }, limit: { flag: "--limit" } } },
  get_profile: { command: "profile", inputs: {} },
  get_library: { command: "library", inputs: {} },
  save: {
    command: "save",
    inputs: {
      url: { arg: "<url>" },
      text: { flag: "--text --text-file" },
      title: { flag: "--title" },
      note: { flag: "--note" },
      category: { flag: "--category" },
      project: { flag: "--project" },
      tags: { flag: "--tag" },
      upload_id: { command: "save --file uploads the file and finishes the save with its upload_id in one command" },
      idempotency_key: { flag: "--idempotency-key" },
      if_exists: { flag: "--if-exists" },
      replaces: { flag: "--replaces" },
      base_revision: { flag: "--base-revision" },
      base_sha256: { command: "save --replaces reads the drop raw and sends its sha256" },
      allow_shrink: { flag: "--allow-shrink" },
      items: { omitted: "One drop per command: run save once per link or file, each with its own --idempotency-key." },
    },
  },
  upload_file: { command: "save", inputs: { name: FROM_THE_FILE, size: FROM_THE_FILE, sha256: FROM_THE_FILE, mime: FROM_THE_FILE } },
  update_drops: {
    command: "update",
    inputs: {
      ids: { arg: "<id...>" },
      title: { flag: "--title" },
      note: { flag: "--note" },
      categories: { flag: "--category" },
      add_tags: { flag: "--add-tag" },
      remove_tags: { flag: "--remove-tag" },
      add_to_project: { flag: "--add-to-project" },
      remove_from_project: { flag: "--remove-from-project" },
      favorite: { flag: "--favorite --no-favorite" },
      pinned: { flag: "--pin --unpin" },
      unread: { flag: "--read --unread" },
      color: { flag: "--color --clear-color" },
    },
  },
  delete_drops: { command: "trash", inputs: { ids: { arg: "<id...>" }, restore: { command: "restore <id...>" } } },
  manage_projects: {
    command: "projects",
    inputs: {
      action: { arg: "create | rename | delete" },
      id: { arg: "<id>" },
      name: { arg: "<name>" },
      icon: { omitted: "A project's icon is picked in the app; the command line names and renames projects." },
      color: { omitted: "A project's color is picked in the app; the command line names and renames projects." },
    },
  },
  manage_categories: {
    command: "categories",
    inputs: {
      action: { arg: "create | update | delete" },
      slug: { arg: "<slug>" },
      name: { flag: "--name" },
      description: { flag: "--description" },
    },
  },
  list_colors: { command: "colors", inputs: {} },
  create_color: { command: "colors create", inputs: { name: { arg: "<name>" }, hex: { flag: "--hex" } } },
  list_views: { command: "views", inputs: {} },
  edit_drop: {
    command: "push",
    inputs: {
      id: { command: "pull records it in .mydrops.json beside the file" },
      base_revision: { command: "pull records the revision it wrote; push sends it" },
      edits: { omitted: "push sends the whole file with base_sha256; edits are for an agent changing a part of the raw text" },
      text: { arg: "<file>" },
      base_sha256: { command: "pull records the server's sha256 of what it wrote; push sends it" },
      allow_shrink: { flag: "--allow-shrink" },
      title: { flag: "--title" },
      message: { flag: "--message" },
      idempotency_key: { command: "push makes one from the drop, the base revision and the text, so a re-run can't make two revisions" },
    },
  },
  history: { command: "log", inputs: { id: { arg: "<id|file>" }, limit: { flag: "--limit" }, cursor: { flag: "--cursor" } } },
  restore_revision: {
    command: "restore",
    inputs: {
      id: { arg: "<id>" },
      revision: { flag: "--revision" },
      base_revision: { omitted: "restore --revision brings that revision back over whatever is newest; it never needs the current one." },
      message: { flag: "--message" },
    },
  },
};
