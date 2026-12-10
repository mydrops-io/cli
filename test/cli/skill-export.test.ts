// mydrops skill export: a skill as the folder the app's "Download as files" gives (<name>/SKILL.md
// and each of its files at its path), an instruction as one <title>.md, against a fake API that
// serves d4's P2 shapes. File bytes come from each file's signed link, fetched without the key.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { main } from "../../src/cli.ts";
import { EXIT } from "../../src/deps.ts";
import { safeName } from "../../src/skill-export.ts";
import { CARD, GOOD_KEY, fakeDeps, json } from "./fake.ts";
import type { Route } from "./fake.ts";

const SKILL_TEXT = "---\nname: release-notes\ndescription: Write the release notes.\n---\n\n# Release notes\n\nRead CHANGELOG.md.\n";
const SIGNED = "https://files.example.test/signed";

/** One skill (s1) with two files, one instruction (i1), one plain note (n1). */
function api(files: { id: string; path: string }[] = [{ id: "f1", path: "scripts/check.mjs" }, { id: "f2", path: "README.md" }]): Route {
  const bytes: Record<string, Buffer> = { f1: Buffer.from("console.log('ok');\n"), f2: Buffer.from([0x23, 0x20, 0xff, 0x00, 0x0a]) };
  return (s) => {
    const u = new URL(s.url);
    if (s.method === "GET" && s.path === "/drops/s1") {
      return json(200, { ...CARD, id: "s1", kind: "note", title: "Release notes skill", role: "skill", text: SKILL_TEXT, next_from: null, files, revision: 3 });
    }
    if (s.method === "GET" && s.path === "/drops/i1") {
      return json(200, { ...CARD, id: "i1", kind: "note", title: "How I like answers", role: "instruction", text: "Be brief.\n", next_from: null, revision: 1 });
    }
    if (s.method === "GET" && s.path === "/drops/n1") {
      return json(200, { ...CARD, id: "n1", kind: "note", title: "A note", role: null, text: "Hi.\n", next_from: null, revision: 1 });
    }
    const file = /^\/drops\/(f\d)\/file$/.exec(s.path);
    if (s.method === "GET" && file) return json(200, { url: `${SIGNED}/${file[1]}`, expires_at: "2026-12-10T10:10:00.000Z" });
    if (u.origin === "https://files.example.test") return new Response(bytes[u.pathname.split("/").pop()!]!, { status: 200 });
    return undefined;
  };
}

const setup = (route: Route = api()) => fakeDeps({ env: { MYDROPS_API_KEY: GOOD_KEY }, routes: [route] });

describe("skill export", () => {
  it("writes <name>/SKILL.md exactly, and each file at its path, from its signed link without the key", async () => {
    const t = setup();
    assert.equal(await main(["skill", "export", "s1"], t.d), EXIT.ok);
    const dir = path.join(t.d.cwd, "release-notes");
    assert.equal(readFileSync(path.join(dir, "SKILL.md"), "utf8"), SKILL_TEXT);
    assert.equal(readFileSync(path.join(dir, "scripts", "check.mjs"), "utf8"), "console.log('ok');\n");
    assert.deepEqual([...readFileSync(path.join(dir, "README.md"))], [0x23, 0x20, 0xff, 0x00, 0x0a]);
    assert.ok(t.seen.some((s) => s.path === "/drops/s1" && new URL(s.url).searchParams.get("raw") === "true"));
    const downloads = t.seen.filter((s) => s.url.startsWith(SIGNED));
    assert.equal(downloads.length, 2);
    assert.ok(downloads.every((s) => !Object.keys(s.headers).some((h) => h.toLowerCase() === "authorization")));
    assert.match(t.out.join("\n"), /Exported release-notes to .*release-notes: SKILL\.md and 2 files\./);
  });

  it("writes into the folder you name, and --json says what it wrote", async () => {
    const t = setup();
    assert.equal(await main(["skill", "export", "s1", "skills", "--json"], t.d), EXIT.ok);
    assert.ok(existsSync(path.join(t.d.cwd, "skills", "release-notes", "SKILL.md")));
    const out = JSON.parse(t.out[0]!) as { id: string; role: string; folder: string; files: string[] };
    assert.equal(out.id, "s1");
    assert.equal(out.role, "skill");
    assert.equal(out.folder, path.join(t.d.cwd, "skills", "release-notes"));
    assert.deepEqual(out.files, ["SKILL.md", "scripts/check.mjs", "README.md"]);
  });

  it("names the folder by the title when the frontmatter has no name", async () => {
    const route: Route = (s) =>
      s.path === "/drops/s2" ? json(200, { ...CARD, id: "s2", title: "Weekly: review?", role: "skill", text: "# Steps\n", next_from: null, files: [], revision: 1 }) : undefined;
    const t = setup(route);
    assert.equal(await main(["skill", "export", "s2"], t.d), EXIT.ok);
    assert.equal(readFileSync(path.join(t.d.cwd, "Weekly- review-", "SKILL.md"), "utf8"), "# Steps\n");
  });

  it("writes an instruction as one <title>.md", async () => {
    const t = setup();
    assert.equal(await main(["skill", "export", "i1"], t.d), EXIT.ok);
    assert.equal(readFileSync(path.join(t.d.cwd, "How I like answers.md"), "utf8"), "Be brief.\n");
  });

  it("refuses a drop that is neither a skill nor an instruction, and says what to run", async () => {
    const t = setup();
    assert.equal(await main(["skill", "export", "n1"], t.d), EXIT.error);
    assert.match(t.err.join("\n"), /Only a skill or an instruction exports as files\. Use `mydrops pull n1` for any other drop\./);
  });

  it("names a file MyDrops holds back for a secret, prints MyDrops' fix, and writes nothing", async () => {
    const fix = "This file holds a secret. The owner can keep it or lock it in MyDrops › Secrets found.";
    const held: Route = (s) =>
      s.method === "GET" && s.path === "/drops/f1/file"
        ? json(403, { error: { code: "secret_held", message: "This file holds a secret its owner hasn't reviewed.", retryable: false, fix } })
        : api()(s);
    const t = setup(held);
    assert.equal(await main(["skill", "export", "s1"], t.d), EXIT.error);
    const err = t.err.join("\n");
    assert.match(err, /"scripts\/check\.mjs" holds a secret, so nothing was exported\./);
    assert.ok(err.includes(`\nFix: ${fix}`), err);
    assert.equal(existsSync(path.join(t.d.cwd, "release-notes")), false);
  });

  it("refuses a file path that would leave the skill's folder, and writes nothing", async () => {
    for (const bad of ["../outside.txt", "/etc/passwd", "a/../../b", "a//b", "./a", "..", "\\\\server\\share\\x"]) {
      const t = setup(api([{ id: "f1", path: bad }]));
      assert.equal(await main(["skill", "export", "s1"], t.d), EXIT.error, bad);
      assert.match(t.err.join("\n"), /can't be written inside the skill's folder/, bad);
      assert.equal(existsSync(path.join(t.d.cwd, "release-notes")), false, bad);
      assert.ok(!t.seen.some((s) => s.url.startsWith(SIGNED)), bad);
    }
  });

  it("cleans a bare file name's characters the way it cleans a folder name", async () => {
    const t = setup(api([{ id: "f1", path: "notes: v2?.txt" }, { id: "f2", path: "C:/x.txt" }]));
    assert.equal(await main(["skill", "export", "s1"], t.d), EXIT.ok);
    assert.ok(existsSync(path.join(t.d.cwd, "release-notes", "notes- v2-.txt")));
    assert.ok(existsSync(path.join(t.d.cwd, "release-notes", "C-", "x.txt")));
  });

  it("keeps a backslash path inside the folder, as the server stores it", async () => {
    const t = setup(api([{ id: "f1", path: "scripts\\check.mjs" }]));
    assert.equal(await main(["skill", "export", "s1"], t.d), EXIT.ok);
    assert.ok(existsSync(path.join(t.d.cwd, "release-notes", "scripts", "check.mjs")));
  });

  it("won't overwrite files already there unless --force", async () => {
    const t = setup();
    mkdirSync(path.join(t.d.cwd, "release-notes"));
    writeFileSync(path.join(t.d.cwd, "release-notes", "SKILL.md"), "mine\n");
    assert.equal(await main(["skill", "export", "s1"], t.d), EXIT.error);
    assert.match(t.err.join("\n"), /release-notes is there already[\s\S]*--force/);
    assert.equal(readFileSync(path.join(t.d.cwd, "release-notes", "SKILL.md"), "utf8"), "mine\n");
    assert.equal(await main(["skill", "export", "s1", "--force"], t.d), EXIT.ok);
    assert.equal(readFileSync(path.join(t.d.cwd, "release-notes", "SKILL.md"), "utf8"), SKILL_TEXT);
  });

  it("takes export and one drop id", async () => {
    const t = setup();
    assert.equal(await main(["skill", "s1"], t.d), EXIT.usage);
    assert.match(t.err.join("\n"), /mydrops skill export <id> \[<dir>\]/);
    assert.equal(await main(["skill", "export"], t.d), EXIT.usage);
  });
});

describe("safeName", () => {
  it("follows the app's rules", () => {
    assert.equal(safeName('a\\b/c:d*e?f"g<h>i|j\u0001k'), "a-b-c-d-e-f-g-h-i-j-k");
    assert.equal(safeName("name. . "), "name");
    assert.equal(safeName("x".repeat(150)).length, 100);
    assert.equal(safeName("CON"), "CON-");
    assert.equal(safeName("lpt9"), "lpt9-");
    assert.equal(safeName("com1.txt"), "com1-.txt");
    assert.equal(safeName("Lpt9.tar.gz"), "Lpt9-.tar.gz");
    assert.equal(safeName("console.md"), "console.md");
    assert.equal(safeName("nul.md"), "nul-.md");
    assert.equal(safeName("  "), "skill");
    assert.equal(safeName(""), "skill");
  });
});
