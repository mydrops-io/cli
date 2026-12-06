import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { changelogSection, keyShaped, packedFiles, packProblems, tagProblems } from "../../tools/release-lib.ts";

const CHANGELOG = ["# Changelog", "", "## Unreleased", "", "- next thing", "", "## 0.1.0 (06/12/2026)", "", "- First release.", "- init.", "", "## 0.0.9 (01/11/2026)", "", "- old"].join("\n");

describe("changelogSection", () => {
  it("returns a version's entries, without its heading, or null", () => {
    assert.equal(changelogSection(CHANGELOG, "0.1.0"), "- First release.\n- init.");
    assert.equal(changelogSection(CHANGELOG, "0.2.0"), null);
  });
});

describe("tagProblems", () => {
  it("passes a tag that matches package.json and a dated changelog entry", () => {
    assert.deepEqual(tagProblems("v0.1.0", "0.1.0", CHANGELOG), []);
  });
  it("names each mismatch, and refuses an undated entry", () => {
    assert.deepEqual(tagProblems("v0.1.1", "0.1.0", CHANGELOG), ["tag v0.1.1 does not match package.json version 0.1.0", "CHANGELOG.md has no entry for 0.1.1"]);
    assert.deepEqual(tagProblems("0.1.0", "0.1.0", CHANGELOG), ['tag 0.1.0 must start with "v"']);
    assert.deepEqual(tagProblems("v0.1.0", "0.1.0", CHANGELOG.replace("(06/12/2026)", "(unreleased)")), ["CHANGELOG.md's 0.1.0 entry has no release date (DD/MM/YYYY)"]);
  });
});

describe("packProblems", () => {
  it("passes the build, the README and the licence", () => {
    assert.deepEqual(packProblems(["package.json", "README.md", "LICENSE", "dist/cli.js", "dist/api.js"]), []);
  });
  it("refuses sources, tests, env files and a package without the CLI", () => {
    const p = packProblems(["package.json", "README.md", "LICENSE", "src/cli.ts", "test/x.test.ts", ".env"]);
    assert.ok(p.includes("dist/cli.js is missing"));
    for (const f of ["src/cli.ts", "test/x.test.ts", ".env"]) assert.ok(p.includes(`${f} should not be published`), f);
  });
});

describe("keyShaped", () => {
  it("finds a string shaped like a MyDrops key, and not the placeholder or short test keys", () => {
    const fake = "mdk_" + "Ab3".repeat(14) + "x";
    assert.deepEqual(keyShaped(`const k = "${fake}";`), [fake]);
    assert.deepEqual(keyShaped("mdk_your_key_here and mdk_test_notarealkey1234"), []);
  });
});

describe("packedFiles", () => {
  const entry = { name: "mydrops", version: "0.1.0", files: [{ path: "package.json" }, { path: "dist\\cli.js" }] };
  it("reads npm 11's list and npm 12's object", () => {
    assert.deepEqual(packedFiles(JSON.stringify([entry])), ["package.json", "dist/cli.js"]);
    assert.deepEqual(packedFiles(JSON.stringify({ mydrops: entry })), ["package.json", "dist/cli.js"]);
    assert.throws(() => packedFiles("{}"), /npm pack --json listed no package/);
  });
});
