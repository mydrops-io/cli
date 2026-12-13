import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { COMMANDS, UsageError, parseCli } from "../../src/args.ts";

const bad = (argv: string[], re?: RegExp) => assert.throws(() => parseCli(argv), (e: unknown) => e instanceof UsageError && (!re || re.test(e.message)));

describe("parseCli", () => {
  it("reads help, version and each command's --help", () => {
    assert.equal(parseCli([]).cmd, "help");
    assert.equal(parseCli(["--help"]).cmd, "help");
    assert.equal(parseCli(["-v"]).cmd, "version");
    const h = parseCli(["search", "x", "--help"]);
    assert.ok(h.cmd === "help" && h.topic?.name === "search");
    const h2 = parseCli(["help", "save"]);
    assert.ok(h2.cmd === "help" && h2.topic?.name === "save");
  });

  it("has every command of the public table", () => {
    assert.deepEqual(COMMANDS.map((c) => c.name), ["init", "login", "logout", "whoami", "profile", "context", "library", "search", "ask", "ls", "digest", "resurface", "get", "related", "save", "update", "trash", "restore", "projects", "categories", "colors", "views", "pull", "push", "log", "diff", "skill"]);
  });

  it("reads init's switches and repeatable --agent", () => {
    const p = parseCli(["init", "--key", "--project", "--no-skills", "--no-mcp", "--agent", "codex", "--agent", "claude-code"]);
    assert.deepEqual(p, { cmd: "init", key: true, project: true, skills: false, mcp: false, agents: ["codex", "claude-code"] });
    assert.deepEqual(parseCli(["init"]), { cmd: "init", key: false, project: false, skills: true, mcp: true, agents: [] });
    bad(["init", "--agent", "notepad"], /Unknown agent/);
  });

  it("never takes a key on the command line", () => {
    bad(["login", "--key", "mdk_your_key_here"]);
    bad(["init", "--key=mdk_your_key_here"]);
  });

  it("maps search's flags to the API's query", () => {
    const p = parseCli(["search", "onboarding", "screens", "--category", "design", "--after", "2026-11-01", "--before", "2026-12-01", "--archived", "--limit", "5", "--json"]);
    assert.deepEqual(p, {
      cmd: "search",
      json: true,
      query: { q: "onboarding screens", category: "design", project: undefined, tag: undefined, kind: undefined, color: undefined, source: undefined, saved_after: "2026-11-01", saved_before: "2026-12-01", limit: 5 },
      // Archive is gone: --archived is taken and does nothing, with a warning.
      ignored: ["--archived"],
    });
    bad(["search"], /needs what to look for/);
    bad(["search", "x", "--after", "01/11/2026"], /YYYY-MM-DD/);
    bad(["search", "x", "--limit", "0"]);
  });

  it("maps ls's flags", () => {
    const p = parseCli(["ls", "--favorite", "--platform", "x", "--sort", "saved_asc", "--cursor", "c2"]);
    assert.ok(p.cmd === "ls");
    assert.equal(p.query.favorite, true);
    assert.equal(p.query.platform, "x");
    assert.equal(p.query.cursor, "c2");
    assert.equal(p.query.archived, undefined);
    const a = parseCli(["ls", "--archived"]);
    assert.ok(a.cmd === "ls");
    assert.equal(a.query.archived, undefined);
    assert.deepEqual(a.ignored, ["--archived"]);
    bad(["ls", "stray"], /takes no argument/);
  });

  it("reads get with --from", () => {
    assert.deepEqual(parseCli(["get", "d1", "--from", "3"]), { cmd: "get", json: false, id: "d1", from: 3 });
    bad(["get"]);
    bad(["get", "a", "b"]);
  });

  it("reads save's sources and filing, and refuses mixed or missing sources", () => {
    const p = parseCli(["save", "https://example.test/a", "--title", "A", "--project", "Research", "--tag", "x", "--tag", "y", "--category", "design", "--note", "n"]);
    assert.deepEqual(p, { cmd: "save", json: false, url: "https://example.test/a", filing: { title: "A", note: "n", category: "design", project: "Research", tags: ["x", "y"] } });
    assert.ok(parseCli(["save", "--text", "hello"]).cmd === "save");
    bad(["save"], /needs a link/);
    bad(["save", "not a link"], /not a link/);
    bad(["save", "--text", "a", "--file", "b"], /one of/);
    bad(["save", "https://example.test", "--file", "b"], /not both/);
  });

  it("reads update into update_drops' fields", () => {
    const p = parseCli(["update", "d1", "d2", "--category", "design", "--add-tag", "a", "--remove-tag", "b", "--add-to-project", "p1", "--no-favorite", "--archive", "--pin"]);
    assert.deepEqual(p, {
      cmd: "update",
      json: false,
      ids: ["d1", "d2"],
      patch: { categories: ["design"], add_tags: ["a"], remove_tags: ["b"], add_to_project: "p1", favorite: false, pinned: true },
      ignored: ["--archive"],
    });
    // Only an Archive flag: nothing to change, said once, and no error.
    assert.deepEqual(parseCli(["update", "d1", "--unarchive"]), { cmd: "update", json: false, ids: ["d1"], patch: {}, ignored: ["--unarchive"] });
    bad(["update", "d1", "d2", "--title", "T"], /one drop at a time/);
    bad(["update", "d1"], /at least one change/);
    bad(["update", "d1", "--pin", "--unpin"], /not both/);
    bad(["update", "--pin"], /at least one drop id/);
  });

  it("reads projects and categories actions", () => {
    assert.deepEqual(parseCli(["projects"]), { cmd: "projects", json: false, action: "list" });
    assert.deepEqual(parseCli(["projects", "create", "Q1", "research"]), { cmd: "projects", json: false, action: "create", name: "Q1 research" });
    assert.deepEqual(parseCli(["projects", "rename", "p1", "New", "name"]), { cmd: "projects", json: false, action: "rename", id: "p1", name: "New name" });
    assert.deepEqual(parseCli(["projects", "delete", "p1"]), { cmd: "projects", json: false, action: "delete", id: "p1" });
    bad(["projects", "explode"]);
    assert.deepEqual(parseCli(["categories", "create", "Recipes", "--description", "Food"]), { cmd: "categories", json: false, action: "create", body: { name: "Recipes", description: "Food" } });
    assert.deepEqual(parseCli(["categories", "update", "recipes", "--name", "Food", "--no-auto-archive"]), { cmd: "categories", json: false, action: "update", slug: "recipes", body: { name: "Food" }, ignored: ["--no-auto-archive"] });
    assert.deepEqual(parseCli(["categories", "create", "Recipes", "--auto-archive"]), { cmd: "categories", json: false, action: "create", body: { name: "Recipes" }, ignored: ["--auto-archive"] });
    bad(["categories", "update", "recipes"], /needs --name/);
  });

  it("takes --idempotency-key on save and update, 8 to 255 characters", () => {
    const s = parseCli(["save", "--text", "x", "--idempotency-key", "retry-key-0001"]);
    assert.ok(s.cmd === "save" && s.idempotencyKey === "retry-key-0001");
    const u = parseCli(["update", "d1", "--pin", "--idempotency-key", "retry-key-0002"]);
    assert.ok(u.cmd === "update" && u.idempotencyKey === "retry-key-0002");
    bad(["save", "--text", "x", "--idempotency-key", "short"], /8 to 255/);
  });

  it("takes any number of ids for trash and restore, and at most 100 for update", () => {
    const many = Array.from({ length: 250 }, (_, i) => `d${i}`);
    const t = parseCli(["trash", ...many, "d0"]);
    assert.ok(t.cmd === "trash" && t.ids.length === 250);
    bad(["update", ...many, "--pin"], /at most 100/);
  });

  it("refuses an unknown command or option", () => {
    bad(["nope"], /Unknown command/);
    bad(["ls", "--colour", "red"]);
  });

  // Row colors: a filter on search and ls (any of them), and a color to set or clear on update.
  it("reads --color on search and ls, repeatable, as one comma-separated filter", () => {
    const s = parseCli(["search", "pricing", "--color", "red"]);
    assert.ok(s.cmd === "search");
    assert.equal(s.query.color, "red");
    const l = parseCli(["ls", "--color", "red", "--color", "Client work"]);
    assert.ok(l.cmd === "ls");
    assert.equal(l.query.color, "red,Client work");
  });

  // Provenance: where drops came from (agent, manual, a channel), any of them.
  it("reads --source on search and ls, repeatable, as one comma-separated filter", () => {
    const s = parseCli(["search", "pricing", "--source", "manual"]);
    assert.ok(s.cmd === "search");
    assert.equal(s.query.source, "manual");
    const l = parseCli(["ls", "--source", "agent", "--source", "kakao"]);
    assert.ok(l.cmd === "ls");
    assert.equal(l.query.source, "agent,kakao");
  });

  it("sets a color with --color and clears it with --clear-color on update", () => {
    assert.deepEqual(parseCli(["update", "d1", "--color", "red"]), { cmd: "update", json: false, ids: ["d1"], patch: { color: "red" } });
    assert.deepEqual(parseCli(["update", "d1", "--clear-color"]), { cmd: "update", json: false, ids: ["d1"], patch: { color: null } });
    bad(["update", "d1", "--color", "red", "--clear-color"], /not both/);
  });
});

describe("--help", () => {
  it("has a usage line, a summary and at least one example for every command", () => {
    for (const c of COMMANDS) {
      assert.match(c.usage, new RegExp(`^mydrops ${c.name}\\b`), c.name);
      assert.ok(c.summary.length > 10, c.name);
      assert.ok(c.examples.length > 0 && c.examples.every((e) => /^(npx -y mydrops@latest|mydrops) /.test(e)), c.name);
    }
  });
});
