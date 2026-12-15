// The public text rules: no em dashes, one contact address, no private package or env name.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { ROOT } from "./fixture-path.ts";

const SKIP = new Set(["node_modules", "dist", ".git"]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    if (SKIP.has(n) || n.startsWith(".test-build")) return [];
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(md|ts|mjs|json|yml)$/.test(n) && n !== "package-lock.json" ? [p] : [];
  });
}

const ALL = files(ROOT);
const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join("/");

describe("public text", () => {
  it("finds the files it checks", () => {
    for (const f of ["README.md", "CHANGELOG.md", "RELEASING.md", "src/cli.ts"]) assert.ok(ALL.some((p) => rel(p) === f), f);
  });

  it("spells it License in the README", () => {
    const readme = readFileSync(path.join(ROOT, "README.md"), "utf8");
    assert.match(readme, /^## License$/m);
    assert.ok(!/licence/i.test(readme));
  });

  it("explains how to verify each source and preserve the JSON result", () => {
    const readme = readFileSync(path.join(ROOT, "README.md"), "utf8");
    for (const name of ["mydrops-sync", "read_status", "capture_quality", "shared_topic", "--json"]) assert.ok(readme.includes(name), name);
  });

  it("checks a release with the compiled script, so Node 20 can run it", () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
    assert.ok(!/node tools\/release\.ts/.test(pkg.scripts["release:check"]!), pkg.scripts["release:check"]);
    assert.match(pkg.scripts["release:check"]!, /node \.test-build\/tools\/release\.js/);
    assert.ok(!readFileSync(path.join(ROOT, ".github", "workflows", "release.yml"), "utf8").includes("tools/release.ts"));
  });

  it("has no em dash in any file", () => {
    const bad = ALL.filter((f) => readFileSync(f, "utf8").includes("\u2014")).map(rel);
    assert.deepEqual(bad, []);
  });

  it("gives mydrops@ridio.io as the only email address", () => {
    const found = new Set<string>();
    for (const f of ALL) for (const m of readFileSync(f, "utf8").matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z.]{2,}/g)) found.add(m[0]);
    const others = [...found].filter((e) => e !== "mydrops@ridio.io");
    assert.deepEqual(others, []);
  });

  it("names no workspace package and no env name beyond MYDROPS_API_KEY and MYDROPS_API_URL", () => {
    // Built from parts, so this file does not hold the words it looks for.
    const scope = new RegExp(["@", "repo", "/"].join(""));
    const env = new RegExp(["MYDROPS", "_(?!API_KEY|API_URL)[A-Z_]+"].join(""));
    const bad = ALL.filter((f) => {
      const text = readFileSync(f, "utf8");
      return scope.test(text) || env.test(text);
    }).map(rel);
    assert.deepEqual(bad, []);
  });
});
