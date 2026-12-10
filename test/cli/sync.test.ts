// The pieces of pull and push that need no network: the line diff, the three-way merge, the
// record of what was pulled (.mydrops.json beside the file) and the masked-secret check.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { MASK, STATE_FILE, merge3, newMasks, readState, recordPull, sha256Text, unifiedDiff } from "../../src/sync.ts";

describe("unifiedDiff", () => {
  it("is empty for the same text", () => {
    assert.deepEqual(unifiedDiff("a\nb\n", "a\nb\n", "r3", "yours"), []);
  });

  it("shows a changed line with its context, git-style", () => {
    const before = "one\ntwo\nthree\nfour\nfive\nsix\nseven\n";
    const after = "one\ntwo\nthree\nFOUR\nfive\nsix\nseven\n";
    assert.deepEqual(unifiedDiff(before, after, "revision 3", "notes.md"), [
      "--- revision 3",
      "+++ notes.md",
      "@@ -1,7 +1,7 @@",
      " one",
      " two",
      " three",
      "-four",
      "+FOUR",
      " five",
      " six",
      " seven",
    ]);
  });

  it("keeps far-apart changes in hunks of their own", () => {
    const lines = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);
    const after = [...lines];
    after[1] = "changed 2";
    after[17] = "changed 18";
    const out = unifiedDiff(`${lines.join("\n")}\n`, `${after.join("\n")}\n`, "a", "b");
    assert.equal(out.filter((l: string) => l.startsWith("@@")).length, 2);
  });

  it("shows added and removed lines at the end", () => {
    assert.deepEqual(unifiedDiff("a\n", "a\nb\nc\n", "x", "y").slice(2), ["@@ -1,1 +1,3 @@", " a", "+b", "+c"]);
  });
});

describe("merge3", () => {
  const base = "# Skill\n\nStep one.\nStep two.\nStep three.\n";

  it("takes both sides' changes when they touch different lines", () => {
    const ours = "# Skill\n\nStep one, carefully.\nStep two.\nStep three.\n";
    const theirs = "# Skill\n\nStep one.\nStep two.\nStep three.\nStep four.\n";
    assert.deepEqual(merge3(base, ours, theirs, "revision 5"), {
      text: "# Skill\n\nStep one, carefully.\nStep two.\nStep three.\nStep four.\n",
      conflicts: 0,
    });
  });

  it("takes a change both sides made the same way once", () => {
    const both = base.replace("Step two.", "Step 2.");
    assert.deepEqual(merge3(base, both, both, "revision 5"), { text: both, conflicts: 0 });
  });

  it("marks lines both sides changed differently, with whose is whose", () => {
    const ours = base.replace("Step two.", "Step two, mine.");
    const theirs = base.replace("Step two.", "Step two, theirs.");
    const merged = merge3(base, ours, theirs, "revision 5");
    assert.equal(merged.conflicts, 1);
    assert.equal(
      merged.text,
      "# Skill\n\nStep one.\n<<<<<<< yours\nStep two, mine.\n=======\nStep two, theirs.\n>>>>>>> revision 5\nStep three.\n",
    );
  });
});

describe("the pull record", () => {
  it("is .mydrops.json beside the file, by file name, and keeps other files' records", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mydrops-sync-"));
    recordPull(path.join(dir, "a.md"), { id: "d1", revision: 3, sha256: sha256Text("A") });
    recordPull(path.join(dir, "b.md"), { id: "d2", revision: 1, sha256: sha256Text("B") });
    assert.equal(STATE_FILE, ".mydrops.json");
    const state = readState(dir);
    assert.deepEqual(Object.keys(state.files).sort(), ["a.md", "b.md"]);
    assert.equal(state.files["a.md"]!.revision, 3);
    const raw = JSON.parse(readFileSync(path.join(dir, STATE_FILE), "utf8")) as { about?: string };
    assert.match(raw.about ?? "", /mydrops pull/);
  });

  it("is empty where nothing was pulled, and says so when the file is broken", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mydrops-sync-"));
    assert.deepEqual(readState(dir).files, {});
    writeFileSync(path.join(dir, STATE_FILE), "{ not json");
    assert.throws(() => readState(dir), /\.mydrops\.json .* is not valid JSON/);
  });
});

describe("masked secrets", () => {
  it("finds a mask the pulled text didn't have", () => {
    const pulled = `key: ${MASK("api key", 1)}\n`;
    assert.deepEqual(newMasks(pulled, pulled), []);
    assert.deepEqual(newMasks(pulled, `${pulled}token: ${MASK("token", 2)}\n`), [MASK("token", 2)]);
  });
});
