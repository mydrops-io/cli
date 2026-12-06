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
    assert.deepEqual(COMMANDS.map((c) => c.name), ["init", "login", "logout", "whoami", "library", "search", "ls", "get", "save", "update", "trash", "restore", "projects", "categories"]);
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
      query: { q: "onboarding screens", category: "design", project: undefined, tag: undefined, kind: undefined, saved_after: "2026-11-01", saved_before: "2026-12-01", include_archived: true, limit: 5 },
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
      patch: { categories: ["design"], add_tags: ["a"], remove_tags: ["b"], add_to_project: "p1", favorite: false, archived: true, pinned: true },
    });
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
    assert.deepEqual(parseCli(["categories", "update", "recipes", "--no-auto-archive"]), { cmd: "categories", json: false, action: "update", slug: "recipes", body: { auto_archive: false } });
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
});
