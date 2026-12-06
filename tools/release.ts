// The checks before a release. It is compiled with the tests (tsconfig.test.json), so Node 20
// runs it like the package itself:
//
//   npm run release:check -- --gate <path>
//                                         on the maintainer's machine, before tagging: runs the
//                                         leak gate, the whole suite, the build, and the
//                                         package checks
//   node .test-build/tools/release.js --ci --tag vX.Y.Z --notes <file>
//                                         in the release workflow, after npm test compiled it:
//                                         checks the tag, the package and its contents, writes
//                                         the notes
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { changelogSection, keyShaped, packedFiles, packProblems, tagProblems } from "./release-lib.ts";

/** The package root: the first folder above this file with a package.json (it runs from .test-build/tools/). */
function packageRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  while (!existsSync(path.join(dir, "package.json"))) {
    const up = path.dirname(dir);
    if (up === dir) throw new Error("package.json not found above tools/release");
    dir = up;
  }
  return dir;
}

const root = packageRoot();
const { values } = parseArgs({ options: { ci: { type: "boolean", default: false }, tag: { type: "string" }, notes: { type: "string" }, gate: { type: "string" } } });
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { version: string };
const changelog = readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
// npm.cmd needs a shell on Windows; node's own path may hold a space, so it never gets one.
const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { cwd: root, stdio: "inherit", shell: cmd === npm && process.platform === "win32" });
const problems: string[] = [];

if (!values.ci) {
  const gate = values.gate;
  if (!gate) {
    console.error("Pass --gate <path to the leak gate script>. A release is never tagged without it.");
    process.exit(1);
  }
  run(process.execPath, [gate, root]);
  run(npm, ["test"]);
  run(npm, ["run", "build"]);
}

const tag = values.tag ?? `v${pkg.version}`;
problems.push(...tagProblems(tag, pkg.version, changelog));

const files = packedFiles(execFileSync(npm, ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: root, encoding: "utf8", shell: process.platform === "win32" }));
problems.push(...packProblems(files));
for (const f of files) {
  if (keyShaped(readFileSync(path.join(root, f), "utf8")).length) problems.push(`${f} holds a key-shaped string`);
}

if (problems.length) {
  for (const p of problems) console.error(`release: ${p}`);
  process.exit(1);
}
if (values.notes) writeFileSync(values.notes, (changelogSection(changelog, tag.slice(1)) ?? "") + "\n");
console.log(`release: ${tag} is ready, ${files.length} files in the package.`);
if (!values.ci) console.log(`Tag and push it to publish: git tag ${tag} && git push origin ${tag}`);
