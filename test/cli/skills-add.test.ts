import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cleanEnv, parseInstalled, skillsAddArgs } from "../../src/skills-add.ts";

describe("npx skills add", () => {
  it("asks for every skill in mydrops-io/skills, for the agents found, globally, as JSON", () => {
    assert.deepEqual(skillsAddArgs(["claude-code", "codex"], true), ["-y", "skills", "add", "mydrops-io/skills", "--skill", "*", "--agent", "claude-code", "codex", "--global", "--yes", "--json"]);
    assert.ok(!skillsAddArgs(["cursor"], false).includes("--global"));
  });

  it("strips the npm variables npx sets, and keeps the rest, telemetry switches included", () => {
    assert.deepEqual(cleanEnv({ npm_command: "exec", npm_config_yes: "true", INIT_CWD: "/x", PROJECT_CWD: "/y", PATH: "/bin", DO_NOT_TRACK: "1" }), { PATH: "/bin", DO_NOT_TRACK: "1" });
  });

  it("reads the installed names from the JSON, after any banner text", () => {
    assert.deepEqual(
      parseInstalled(JSON.stringify([{ name: "mydrops-find", status: "installed" }, { name: "mydrops-save", status: "installed" }, { name: "mydrops-organize", status: "failed" }])),
      ["mydrops-find", "mydrops-save"],
    );
    assert.deepEqual(parseInstalled('note\n[{"name":"mydrops-find","status":"installed"}]\n'), ["mydrops-find"]);
    assert.equal(parseInstalled("Error: no skills found"), null);
    assert.equal(parseInstalled('{"error":"x"}'), null);
  });
});
