import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";

import { canOpenBrowser, findOnPath, openerFor, spawnPlan } from "../../src/runner.ts";

describe("spawnPlan", () => {
  it("starts a program directly, and on Windows as one shell line with odd arguments quoted", () => {
    const args = ["-y", "skills", "add", "mydrops-io/skills", "--skill", "*", "--agent", "claude-code", "--global", "--yes", "--json"];
    assert.deepEqual(spawnPlan("npx", args, "linux"), { command: "npx", args, shell: false });
    assert.deepEqual(spawnPlan("npx", args, "win32"), {
      command: 'npx -y skills add mydrops-io/skills --skill "*" --agent claude-code --global --yes --json',
      args: [],
      shell: true,
    });
    assert.equal(spawnPlan("claude", ["mcp", "add", "--transport", "http", "mydrops", "https://mydrops.io/mcp"], "win32").command, "claude mcp add --transport http mydrops https://mydrops.io/mcp");
    assert.equal(spawnPlan("x", ['a b"c'], "win32").command, 'x "a b""c"');
  });
});

describe("findOnPath", () => {
  it("looks through PATH, with PATHEXT on Windows, without starting anything", () => {
    const have = new Set([path.posix.join("/usr/bin", "codex"), path.win32.join("C:\\tools", "claude.CMD")]);
    const exists = (p: string) => have.has(p);
    assert.equal(findOnPath("codex", { PATH: "/bin:/usr/bin" }, "linux", exists), "/usr/bin/codex");
    assert.equal(findOnPath("gemini", { PATH: "/bin:/usr/bin" }, "linux", exists), null);
    assert.equal(findOnPath("claude", { Path: "C:\\Windows;C:\\tools", PATHEXT: ".EXE;.CMD" }, "win32", exists), "C:\\tools\\claude.CMD");
  });
});

describe("canOpenBrowser", () => {
  it("says no in CI, over SSH, and on Linux without a display", () => {
    assert.equal(canOpenBrowser("win32", {}), true);
    assert.equal(canOpenBrowser("darwin", { SSH_CONNECTION: "1 2 3 4" }), false);
    assert.equal(canOpenBrowser("linux", {}), false);
    assert.equal(canOpenBrowser("linux", { DISPLAY: ":0" }), true);
    assert.equal(canOpenBrowser("darwin", { CI: "true" }), false);
  });
});

describe("openerFor", () => {
  it("hands the link to the URL handler on Windows, where start would split it at &", () => {
    const url = "https://mydrops.io/api/auth/oauth2/authorize?a=1&b=2";
    assert.deepEqual(openerFor(url, "win32"), { command: "rundll32", args: ["url.dll,FileProtocolHandler", url] });
    assert.deepEqual(openerFor(url, "darwin"), { command: "open", args: [url] });
    assert.deepEqual(openerFor(url, "linux"), { command: "xdg-open", args: [url] });
  });
});
