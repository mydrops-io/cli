// mydrops as git for a drop: pull, push -m, log, diff, get --revision, restore --revision and
// save --replaces, against a fake of the revisions API (eb's F1 shapes) that keeps real revisions.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { main } from "../../src/cli.ts";
import { EXIT } from "../../src/deps.ts";
import { CARD, GOOD_KEY, fakeDeps, json } from "./fake.ts";
import type { Route, Seen } from "./fake.ts";
import { sha256Text } from "../../src/sync.ts";

/** The server's hash of a body: not the CLI's own, so a test can tell which one push sends. */
const serverSha = (text: string) => `s-${sha256Text(text)}`;

interface Rev {
  text: string;
  title: string;
  by: string;
  message: string | null;
  restored_from?: number;
}

/** One drop with its revisions, served the way /api/v1 serves them. */
function server(kind: "note" | "file" | "link" = "note", texts = ["# Skill\n\nStep one.\nStep two.\n"]) {
  const revs: Rev[] = texts.map((text, i) => ({ text, title: "Skill", by: i ? "agent:claude" : "person", message: i ? `change ${i}` : null }));
  const latest = () => revs.length;
  const card = () => ({ ...CARD, id: "d1", kind, title: revs.at(-1)!.title, revision: latest(), updated_by: revs.at(-1)!.by, ...(kind === "file" ? { file: { name: "SKILL.md", size: 1 } } : { file: null }) });
  const pageSize = 10;
  const route: Route = (s: Seen) => {
    const u = new URL(s.url);
    if (s.method === "GET" && s.path === "/drops/d1") {
      if (kind === "link" && u.searchParams.get("raw") === "true") {
        return json(400, { error: { code: "invalid_request", message: "A link has no editable text.", retryable: false, fix: "Edit its note with update." } });
      }
      const n = Number(u.searchParams.get("revision") ?? latest());
      const rev = revs[n - 1]!;
      // raw: the whole body in one answer, with the server's sha256 and chars.
      const raw = u.searchParams.get("raw") === "true";
      const from = Number(u.searchParams.get("from") ?? 0);
      const text = raw ? rev.text : rev.text.slice(from, from + pageSize);
      const next = raw || from + pageSize >= rev.text.length ? null : from + pageSize;
      return json(200, { ...card(), title: rev.title, text, next_from: next, revision: n, ...(n !== latest() ? { latest_revision: latest() } : {}), ...(raw ? { sha256: serverSha(rev.text), chars: rev.text.length } : {}) });
    }
    if (s.method === "POST" && s.path === "/drops/d1/revisions") {
      const body = JSON.parse(s.body!) as { base_revision: number; base_sha256?: string; allow_shrink?: boolean; text?: string; title?: string; message?: string };
      if (body.base_revision === latest() && body.text !== undefined && body.base_sha256 !== serverSha(revs.at(-1)!.text)) {
        return json(400, { error: { code: "invalid_request", message: "base_sha256 is not the text you read.", retryable: false, fix: "Fetch with raw: true again and send its sha256 as base_sha256." } });
      }
      const current = revs.at(-1)!.text;
      if (body.base_revision === latest() && body.text !== undefined && current.length >= 1000 && body.text.length < current.length / 2 && !body.allow_shrink) {
        return json(400, { error: { code: "invalid_request", message: `The new text is ${body.text.length} characters, under half of the ${current.length} it replaces.`, retryable: false, fix: "If you meant to cut it, send allow_shrink: true; otherwise fetch the whole text with raw: true and edit that." } });
      }
      if (body.base_revision !== latest()) {
        return json(409, {
          error: {
            code: "conflict",
            message: `Drop d1 is at revision ${latest()}, not ${body.base_revision}.`,
            retryable: false,
            fix: `Fetch the drop (now revision ${latest()}), merge, then retry with base_revision ${latest()}.`,
            current: { revision: latest(), updated_at: "2026-12-09T10:00:00.000Z", updated_by: "agent:claude" },
            request_id: "req_1",
          },
        });
      }
      revs.push({ text: body.text ?? revs.at(-1)!.text, title: body.title ?? revs.at(-1)!.title, by: "agent:cli", message: body.message ?? null });
      return json(201, { drop: card(), revision: latest(), previous_revision: latest() - 1 });
    }
    if (s.method === "GET" && s.path === "/drops/d1/revisions") {
      const data = revs
        .map((r, i) => ({ revision: i + 1, at: `2026-12-0${i + 1}T09:00:00.000Z`, by: r.by, by_name: r.by === "person" ? "Oscar" : "Claude", message: r.message, changed: i ? ["text"] : ["text", "title"], ...(r.restored_from ? { restored_from: r.restored_from } : {}) }))
        .reverse();
      return json(200, { data, has_more: false, next_cursor: null });
    }
    const restore = s.path.match(/^\/drops\/d1\/revisions\/(\d+)\/restore$/);
    if (s.method === "POST" && restore) {
      const n = Number(restore[1]);
      revs.push({ ...revs[n - 1]!, by: "agent:cli", message: "restored", restored_from: n });
      return json(201, { drop: card(), revision: latest(), restored_from: n });
    }
    return undefined;
  };
  return { route, revs, push: (text: string) => revs.push({ text, title: "Skill", by: "agent:claude", message: "theirs" }) };
}

function setup(kind: "note" | "file" | "link" = "note", texts?: string[]) {
  const srv = server(kind, texts);
  const f = fakeDeps({ env: { MYDROPS_API_KEY: GOOD_KEY }, routes: [srv.route] });
  const file = (name: string) => path.join(f.d.cwd, name);
  const record = () => JSON.parse(readFileSync(file(".mydrops.json"), "utf8")) as { files: Record<string, { id: string; revision: number }> };
  return { ...f, srv, file, record };
}

describe("pull", () => {
  it("writes the drop's raw text byte for byte, every page, and records the revision beside it", async () => {
    const t = setup();
    assert.equal(await main(["pull", "d1", "skill.md"], t.d), EXIT.ok);
    assert.equal(readFileSync(t.file("skill.md"), "utf8"), t.srv.revs[0]!.text);
    assert.ok(t.seen.every((s) => s.path !== "/drops/d1" || new URL(s.url).searchParams.get("raw") === "true"));
    assert.deepEqual(t.record().files["skill.md"], { ...t.record().files["skill.md"], id: "d1", revision: 1 });
    assert.match(t.out.join("\n"), /Pulled Skill \(revision 1\) to skill\.md/);
    assert.match(t.out.join("\n"), /mydrops push skill\.md -m/);
  });

  it("names the file after a file drop's file, or a note's title", async () => {
    const files = setup("file");
    assert.equal(await main(["pull", "d1"], files.d), EXIT.ok);
    assert.ok(existsSync(files.file("SKILL.md")));
    const notes = setup("note");
    assert.equal(await main(["pull", "d1"], notes.d), EXIT.ok);
    assert.ok(existsSync(notes.file("Skill.md")));
  });

  it("says why a link can't be pulled, with the server's fix", async () => {
    const t = setup("link");
    assert.equal(await main(["pull", "d1", "x.md"], t.d), EXIT.usage);
    assert.match(t.err.join("\n"), /Fix: Edit its note/);
  });

  it("won't overwrite changes that weren't pushed, and says the three ways on", async () => {
    const t = setup();
    await main(["pull", "d1", "skill.md"], t.d);
    writeFileSync(t.file("skill.md"), "mine\n");
    assert.equal(await main(["pull", "d1", "skill.md"], t.d), EXIT.error);
    const said = t.err.join("\n");
    assert.match(said, /skill\.md has changes you haven't pushed/);
    assert.match(said, /mydrops push skill\.md -m/);
    assert.match(said, /mydrops pull d1 skill\.md --merge/);
    assert.match(said, /--force/);
    assert.equal(readFileSync(t.file("skill.md"), "utf8"), "mine\n");
    assert.equal(await main(["pull", "d1", "skill.md", "--force"], t.d), EXIT.ok);
    assert.equal(readFileSync(t.file("skill.md"), "utf8"), t.srv.revs[0]!.text);
  });
});

describe("push", () => {
  it("sends the file with the pulled revision as base_revision and the message, and records the new one", async () => {
    const t = setup();
    await main(["pull", "d1", "skill.md"], t.d);
    writeFileSync(t.file("skill.md"), "# Skill\n\nStep one.\nStep two.\nStep three.\n");
    assert.equal(await main(["push", "skill.md", "-m", "Add step three"], t.d), EXIT.ok);
    const sent = t.seen.find((s) => s.method === "POST")!;
    assert.deepEqual(JSON.parse(sent.body!), {
      base_revision: 1,
      base_sha256: serverSha("# Skill\n\nStep one.\nStep two.\n"),
      text: "# Skill\n\nStep one.\nStep two.\nStep three.\n",
      message: "Add step three",
    });
    assert.ok(sent.headers["Idempotency-Key"]?.startsWith("push-d1-1-"));
    assert.equal(t.record().files["skill.md"]!.revision, 2);
    assert.match(t.out.join("\n"), /Pushed skill\.md: Skill is at revision 2/);
  });

  it("has nothing to push when the file is as pulled", async () => {
    const t = setup();
    await main(["pull", "d1", "skill.md"], t.d);
    assert.equal(await main(["push", "skill.md"], t.d), EXIT.ok);
    assert.match(t.out.at(-1)!, /Nothing to push: skill\.md is as revision 1/);
    assert.ok(!t.seen.some((s) => s.method === "POST"));
  });

  it("pushes every changed pulled file in the folder when none is named", async () => {
    const t = setup();
    await main(["pull", "d1", "skill.md"], t.d);
    writeFileSync(t.file("skill.md"), "changed\n");
    assert.equal(await main(["push", "-m", "all"], t.d), EXIT.ok);
    assert.equal(t.srv.revs.length, 2);
  });

  it("says what a file that was never pulled needs", async () => {
    const t = setup();
    writeFileSync(t.file("new.md"), "x\n");
    assert.equal(await main(["push", "new.md"], t.d), EXIT.usage);
    assert.match(t.err.join("\n"), /new\.md wasn't pulled.*mydrops pull <id> new\.md.*mydrops save --text-file new\.md/s);
  });

  it("on a conflict shows what changed since the pull, and the merge to run", async () => {
    const t = setup();
    await main(["pull", "d1", "skill.md"], t.d);
    t.srv.push("# Skill\n\nStep one.\nStep two.\nStep four.\n");
    writeFileSync(t.file("skill.md"), "# Skill\n\nStep zero.\nStep one.\nStep two.\n");
    assert.equal(await main(["push", "skill.md", "-m", "mine"], t.d), EXIT.error);
    const said = t.err.join("\n");
    assert.match(said, /Skill changed since you pulled it: revision 2, by claude\./);
    assert.match(said, /\+Step four\./);
    assert.match(said, /Fix: mydrops pull d1 skill\.md --merge, then mydrops push skill\.md -m "mine"/);
    assert.equal(t.record().files["skill.md"]!.revision, 1);
  });

  it("with --json, a conflict prints the API's error and exits 1", async () => {
    const t = setup();
    await main(["pull", "d1", "skill.md"], t.d);
    t.srv.push("theirs\n");
    writeFileSync(t.file("skill.md"), "mine\n");
    assert.equal(await main(["push", "skill.md", "--json"], t.d), EXIT.error);
    const body = JSON.parse(t.out.at(-1)!) as { error: { code: string; current: { revision: number } } };
    assert.equal(body.error.code, "conflict");
    assert.equal(body.error.current.revision, 2);
  });

  it("refuses a file with merge marks, or a secret mask the pull didn't have", async () => {
    const t = setup();
    await main(["pull", "d1", "skill.md"], t.d);
    writeFileSync(t.file("skill.md"), "<<<<<<< yours\na\n=======\nb\n>>>>>>> revision 2\n");
    assert.equal(await main(["push", "skill.md"], t.d), EXIT.usage);
    assert.match(t.err.join("\n"), /still has merge marks/);
    writeFileSync(t.file("skill.md"), "key: [hidden: api key #3]\n");
    assert.equal(await main(["push", "skill.md"], t.d), EXIT.usage);
    assert.match(t.err.join("\n"), /\[hidden: api key #3\].*a mask can only stay as it was/s);
    assert.ok(!t.seen.some((s) => s.method === "POST"));
  });
});

describe("pull --merge", () => {
  it("merges the latest into the file, keeps both sides' changes, and moves the record to the latest", async () => {
    const t = setup();
    await main(["pull", "d1", "skill.md"], t.d);
    t.srv.push("# Skill\n\nStep one.\nStep two.\nStep four.\n");
    writeFileSync(t.file("skill.md"), "# Skill\n\nStep zero.\nStep one.\nStep two.\n");
    assert.equal(await main(["pull", "d1", "skill.md", "--merge"], t.d), EXIT.ok);
    assert.equal(readFileSync(t.file("skill.md"), "utf8"), "# Skill\n\nStep zero.\nStep one.\nStep two.\nStep four.\n");
    assert.equal(t.record().files["skill.md"]!.revision, 2);
    assert.match(t.out.join("\n"), /Merged revision 2 into skill\.md.*mydrops push skill\.md -m/s);
    assert.equal(await main(["push", "skill.md", "-m", "both"], t.d), EXIT.ok);
    assert.equal(t.srv.revs.at(-1)!.text, "# Skill\n\nStep zero.\nStep one.\nStep two.\nStep four.\n");
  });

  it("marks the lines both changed and says to fix them before pushing", async () => {
    const t = setup();
    await main(["pull", "d1", "skill.md"], t.d);
    t.srv.push("# Skill\n\nStep one.\nStep two, theirs.\n");
    writeFileSync(t.file("skill.md"), "# Skill\n\nStep one.\nStep two, mine.\n");
    assert.equal(await main(["pull", "d1", "skill.md", "--merge"], t.d), EXIT.error);
    assert.match(readFileSync(t.file("skill.md"), "utf8"), /<<<<<<< yours\nStep two, mine\.\n=======\nStep two, theirs\.\n>>>>>>> revision 2\n/);
    assert.match(t.err.join("\n"), /1 place both changed.*Fix: edit the marked lines in skill\.md, then mydrops push skill\.md -m/s);
  });
});

describe("log, diff, get --revision, restore --revision, save --replaces", () => {
  it("log lists revisions newest first: who, when, the message and what changed", async () => {
    const t = setup("note", ["a\n", "b\n"]);
    assert.equal(await main(["log", "d1"], t.d), EXIT.ok);
    assert.deepEqual(t.out, ["r2  2026-12-02 09:00  Claude  change 1  [text]", "r1  2026-12-01 09:00  Oscar  [text, title]"]);
  });

  it("log names a key once with the app it came from, and calls a first revision with no fields created", async () => {
    const revisions = [
      { revision: 3, at: "2026-12-03T09:00:00.000Z", by: "agent:Laptop (mcp-stdio)", by_name: "Laptop (mcp-stdio)", message: null, changed: ["text"] },
      { revision: 2, at: "2026-12-02T09:00:00.000Z", by: "agent:New-user run (cli)", by_name: "New-user run (cli)", message: "fix", changed: ["text"] },
      { revision: 1, at: "2026-12-01T09:00:00.000Z", by: "person", by_name: "Oscar", message: null, changed: [] },
    ];
    const t = fakeDeps({ env: { MYDROPS_API_KEY: GOOD_KEY }, routes: [(s) => (s.method === "GET" && s.path === "/drops/d1/revisions" ? json(200, { data: revisions, has_more: false, next_cursor: null }) : undefined)] });
    assert.equal(await main(["log", "d1"], t.d), EXIT.ok);
    assert.deepEqual(t.out, ["r3  2026-12-03 09:00  Laptop (mydrops-mcp)  [text]", "r2  2026-12-02 09:00  New-user run (CLI)  fix  [text]", "r1  2026-12-01 09:00  Oscar  created"]);
  });

  it("log takes a pulled file as well as an id", async () => {
    const t = setup();
    await main(["pull", "d1", "skill.md"], t.d);
    assert.equal(await main(["log", "skill.md"], t.d), EXIT.ok);
    assert.ok(t.seen.some((s) => s.path === "/drops/d1/revisions"));
  });

  it("diff <file> shows your changes since the pull", async () => {
    const t = setup("note", ["a\nb\n"]);
    await main(["pull", "d1", "x.md"], t.d);
    writeFileSync(t.file("x.md"), "a\nB\n");
    assert.equal(await main(["diff", "x.md"], t.d), EXIT.ok);
    assert.deepEqual(t.out.slice(-4), ["@@ -1,2 +1,2 @@", " a", "-b", "+B"]);
    assert.equal(t.out.at(-6), "--- revision 1");
    assert.equal(t.out.at(-5), "+++ x.md");
  });

  it("diff <id> <rev> shows that revision against the latest; two revisions against each other", async () => {
    const t = setup("note", ["a\n", "a\nb\n", "a\nb\nc\n"]);
    assert.equal(await main(["diff", "d1", "1"], t.d), EXIT.ok);
    assert.deepEqual(t.out.slice(0, 2), ["--- revision 1", "+++ revision 3"]);
    t.out.length = 0;
    assert.equal(await main(["diff", "d1", "1", "2"], t.d), EXIT.ok);
    assert.deepEqual(t.out, ["--- revision 1", "+++ revision 2", "@@ -1,1 +1,2 @@", " a", "+b"]);
  });

  it("get --revision --raw asks for that revision's raw text", async () => {
    const t = setup("note", ["a\n", "b\n"]);
    assert.equal(await main(["get", "d1", "--revision", "1", "--raw", "--json"], t.d), EXIT.ok);
    const q = Object.fromEntries(new URL(t.seen[0]!.url).searchParams);
    assert.deepEqual(q, { revision: "1", raw: "true" });
  });

  it("restore --revision brings a revision back as a new one", async () => {
    const t = setup("note", ["a\n", "b\n"]);
    assert.equal(await main(["restore", "d1", "--revision", "1", "-m", "back"], t.d), EXIT.ok);
    assert.deepEqual(JSON.parse(t.seen[0]!.body!), { message: "back" });
    assert.equal(t.seen[0]!.path, "/drops/d1/revisions/1/restore");
    assert.match(t.out.join("\n"), /Restored revision 1 of Skill as revision 3/);
  });

  it("restore --revision takes one id, and Trash restore stays as it was", async () => {
    const t = setup();
    assert.equal(await main(["restore", "d1", "d2", "--revision", "1"], t.d), EXIT.usage);
    assert.match(t.err.join("\n"), /--revision restores one drop/);
  });

  it("save --replaces --base-revision adds a revision to that drop", async () => {
    const t = fakeDeps({
      env: { MYDROPS_API_KEY: GOOD_KEY },
      routes: [
        (s) => (s.method === "GET" && s.path === "/drops/d1" ? json(200, { ...CARD, id: "d1", text: "Old.\n", next_from: null, revision: 3, sha256: "s-old" }) : undefined),
        (s) => (s.method === "POST" && s.path === "/drops" ? json(200, { drop: CARD, created: false, revision: 4, replaced: "d1" }) : undefined),
      ],
    });
    writeFileSync(path.join(t.d.cwd, "notes.md"), "# Notes\n\nNew.\n");
    assert.equal(await main(["save", "--text-file", "notes.md", "--replaces", "d1", "--base-revision", "3"], t.d), EXIT.ok);
    const body = JSON.parse(t.seen.find((x) => x.method === "POST")!.body!) as Record<string, unknown>;
    assert.equal(body.replaces, "d1");
    assert.equal(body.base_revision, 3);
    assert.match(t.out.join("\n"), /Saved as revision 4 of d1/);
  });
});

describe("edit safety (F1 addendum)", () => {
  it("pull reads the whole text in one raw answer and push sends the server's sha256 as base_sha256", async () => {
    const t = setup();
    await main(["pull", "d1", "skill.md"], t.d);
    assert.equal(t.seen.filter((x) => x.path === "/drops/d1").length, 1);
    writeFileSync(t.file("skill.md"), "# Skill\n\nStep one.\nStep two.\nStep three.\n");
    assert.equal(await main(["push", "skill.md", "-m", "three"], t.d), EXIT.ok);
    const sent = JSON.parse(t.seen.find((x) => x.method === "POST")!.body!) as { base_sha256: string };
    assert.equal(sent.base_sha256, serverSha(t.srv.revs[0]!.text));
  });

  it("a push that cuts a long file to under half is refused with the fix, and --allow-shrink sends it", async () => {
    const long = `# Long\n${"A line of the skill.\n".repeat(80)}`;
    const t = setup("note", [long]);
    await main(["pull", "d1", "skill.md"], t.d);
    writeFileSync(t.file("skill.md"), "# Long\nShort now.\n");
    assert.equal(await main(["push", "skill.md", "-m", "cut"], t.d), EXIT.usage);
    assert.match(t.err.join("\n"), /under half/);
    assert.match(t.err.join("\n"), /Fix: .*mydrops push skill\.md --allow-shrink/);
    assert.equal(t.srv.revs.length, 1);
    assert.equal(await main(["push", "skill.md", "-m", "cut", "--allow-shrink"], t.d), EXIT.ok);
    const last = JSON.parse(t.seen.filter((x) => x.method === "POST").at(-1)!.body!) as { allow_shrink?: boolean };
    assert.equal(last.allow_shrink, true);
    assert.equal(t.srv.revs.length, 2);
  });
});

describe("save --replaces (F1 addendum)", () => {
  it("reads the drop raw at --base-revision for its sha256 and sends it as base_sha256", async () => {
    const t = fakeDeps({
      env: { MYDROPS_API_KEY: GOOD_KEY },
      routes: [
        (s) => (s.method === "GET" && s.path === "/drops/d1" ? json(200, { ...CARD, id: "d1", kind: "note", text: "Old.\n", next_from: null, revision: 3, sha256: "s-abc" }) : undefined),
        (s) => (s.method === "POST" && s.path === "/drops" ? json(200, { drop: CARD, created: false, revision: 4, replaced: "d1" }) : undefined),
      ],
    });
    writeFileSync(path.join(t.d.cwd, "notes.md"), "# Notes\n\nNew.\n");
    assert.equal(await main(["save", "--text-file", "notes.md", "--replaces", "d1", "--base-revision", "3"], t.d), EXIT.ok);
    const read = t.seen.find((s) => s.method === "GET")!;
    assert.deepEqual(Object.fromEntries(new URL(read.url).searchParams), { raw: "true", revision: "3" });
    const body = JSON.parse(t.seen.find((s) => s.method === "POST")!.body!) as Record<string, unknown>;
    assert.equal(body.base_sha256, "s-abc");
    assert.equal(body.base_revision, 3);
  });
});

describe("save --replaces --allow-shrink", () => {
  it("sends allow_shrink with replaces", async () => {
    const t = fakeDeps({
      env: { MYDROPS_API_KEY: GOOD_KEY },
      routes: [
        (s) => (s.method === "GET" && s.path === "/drops/d1" ? json(200, { ...CARD, id: "d1", text: "Old.\n", next_from: null, revision: 3, sha256: "s-old" }) : undefined),
        (s) => (s.method === "POST" && s.path === "/drops" ? json(200, { drop: CARD, created: false, revision: 4, replaced: "d1" }) : undefined),
      ],
    });
    writeFileSync(path.join(t.d.cwd, "short.md"), "Short.\n");
    assert.equal(await main(["save", "--text-file", "short.md", "--replaces", "d1", "--allow-shrink"], t.d), EXIT.ok);
    const body = JSON.parse(t.seen.find((s) => s.method === "POST")!.body!) as Record<string, unknown>;
    assert.equal(body.allow_shrink, true);
    const bad = fakeDeps({ env: { MYDROPS_API_KEY: GOOD_KEY } });
    writeFileSync(path.join(bad.d.cwd, "x.md"), "x\n");
    assert.equal(await main(["save", "--text-file", "x.md", "--allow-shrink"], bad.d), EXIT.usage);
    assert.match(bad.err.join("\n"), /--allow-shrink goes with --replaces/);
  });
});
