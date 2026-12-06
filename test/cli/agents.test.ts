import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { detectAgents, foreignSkills, installSkills, installTargets, namedAgents } from "../../src/agents.ts";
import { temp } from "./fake.ts";

const OURS = "metadata:\n  source: https://github.com/mydrops-io/skills\n";
const ourSkill = (name: string) => `---\nname: ${name}\n${OURS}---\n`;

function skillsSource() {
  const src = temp("md-skills-");
  for (const name of ["mydrops-find", "mydrops-save"]) {
    mkdirSync(path.join(src, name, "references"), { recursive: true });
    writeFileSync(path.join(src, name, "SKILL.md"), ourSkill(name));
    writeFileSync(path.join(src, name, "references", "cli.md"), "# cli\n");
  }
  mkdirSync(path.join(src, "not-a-skill"));
  writeFileSync(path.join(src, "stray.md"), "x");
  return src;
}

describe("detectAgents", () => {
  it("finds the agents whose home folders exist, OpenCode under ~/.config", () => {
    const home = temp("md-home-");
    for (const d of [".claude", ".codex", path.join(".config", "opencode")]) mkdirSync(path.join(home, d), { recursive: true });
    assert.deepEqual(detectAgents(home, {}).map((a) => a.id), ["claude-code", "codex", "opencode"]);
  });

  it("reads CODEX_HOME, and finds agy and devin on PATH", () => {
    const home = temp("md-home-");
    assert.deepEqual(detectAgents(home, { CODEX_HOME: temp("md-codex-") }).map((a) => a.id), ["codex"]);
    assert.deepEqual(detectAgents(home, {}, (c) => c === "agy" || c === "devin").map((a) => a.id), ["antigravity-cli", "devin"]);
  });

  it("finds Devin Desktop in %APPDATA%, and gives it the MCP server only", () => {
    const home = temp("md-home-");
    const appdata = temp("md-appdata-");
    mkdirSync(path.join(appdata, "devin"));
    const [devin] = detectAgents(home, { APPDATA: appdata });
    assert.equal(devin?.id, "devin");
    assert.equal(devin?.skills, false);
    assert.equal(namedAgents(["claude-code"], home)[0]?.skills, true);
  });

  it("finds nothing in an empty home", () => {
    assert.deepEqual(detectAgents(temp("md-home-"), {}), []);
  });
});

describe("installTargets", () => {
  it("puts each agent's skills in its own global folder, sharing ~/.agents/skills once", () => {
    const home = temp("md-home-");
    for (const d of [".claude", ".cursor", ".codex", ".gemini"]) mkdirSync(path.join(home, d));
    const t = installTargets(detectAgents(home, {}), { project: null });
    assert.deepEqual(t.map((x) => x.dir), [path.join(home, ".claude", "skills"), path.join(home, ".cursor", "skills"), path.join(home, ".agents", "skills")]);
    assert.deepEqual(t[2]!.agents, ["Codex", "Gemini CLI"]);
  });

  it("with a project, installs into the project's folders instead", () => {
    const home = temp("md-home-");
    const project = temp("md-proj-");
    const t = installTargets(namedAgents(["claude-code", "codex"], home), { project });
    assert.deepEqual(t.map((x) => x.dir), [path.join(project, ".claude", "skills"), path.join(project, ".agents", "skills")]);
  });
});

describe("installSkills", () => {
  it("copies every skill folder that has a SKILL.md, and overwrites an older copy of ours", () => {
    const dest = path.join(temp("md-dest-"), "skills");
    mkdirSync(path.join(dest, "mydrops-save"), { recursive: true });
    writeFileSync(path.join(dest, "mydrops-save", "SKILL.md"), `${ourSkill("mydrops-save")}old\n`);
    const r = installSkills(skillsSource(), dest);
    assert.deepEqual(r, { installed: ["mydrops-find", "mydrops-save"], kept: [] });
    assert.equal(readFileSync(path.join(dest, "mydrops-save", "SKILL.md"), "utf8"), ourSkill("mydrops-save"));
    assert.ok(existsSync(path.join(dest, "mydrops-find", "references", "cli.md")));
    assert.ok(!existsSync(path.join(dest, "not-a-skill")));
    assert.ok(!existsSync(path.join(dest, "stray.md")));
  });

  it("never replaces a skill of the same name from somewhere else", () => {
    const dest = path.join(temp("md-dest-"), "skills");
    mkdirSync(path.join(dest, "mydrops-find"), { recursive: true });
    writeFileSync(path.join(dest, "mydrops-find", "SKILL.md"), "someone else's\n");
    const r = installSkills(skillsSource(), dest);
    assert.deepEqual(r, { installed: ["mydrops-save"], kept: ["mydrops-find"] });
    assert.equal(readFileSync(path.join(dest, "mydrops-find", "SKILL.md"), "utf8"), "someone else's\n");
  });
});

describe("foreignSkills", () => {
  it("lists mydrops- folders that did not come from mydrops-io/skills, and nothing else", () => {
    const dir = temp("md-dest-");
    for (const [n, body] of [["mydrops-find", ourSkill("mydrops-find")], ["mydrops-mine", "mine"], ["other", "x"]] as const) {
      mkdirSync(path.join(dir, n));
      writeFileSync(path.join(dir, n, "SKILL.md"), body);
    }
    assert.deepEqual(foreignSkills([dir, dir, path.join(dir, "missing")]), [path.join(dir, "mydrops-mine")]);
  });
});
