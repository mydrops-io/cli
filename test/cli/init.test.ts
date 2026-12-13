import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { configPath, readConfig, saveConfig } from "../../src/config.ts";
import { EXIT } from "../../src/deps.ts";
import { WHY_SIGN_IN, runInit } from "../../src/init.ts";
import type { InitOptions } from "../../src/init.ts";
import { GOOD_KEY, fakeDeps, fakeRunner, json, temp } from "./fake.ts";

const OPTS: InitOptions = { key: false, project: false, skills: false, mcp: false, agents: [] };
const ALL: InitOptions = { ...OPTS, skills: true, mcp: true };
const OURS = "---\nname: mydrops-find\nmetadata:\n  source: https://github.com/mydrops-io/skills\n---\n";

function skillsDir() {
  const d = temp("md-skills-");
  mkdirSync(path.join(d, "mydrops-find"));
  writeFileSync(path.join(d, "mydrops-find", "SKILL.md"), OURS);
  return d;
}

const INSTALLED = JSON.stringify([
  { name: "mydrops-find", status: "installed" },
  { name: "mydrops-save", status: "installed" },
  { name: "mydrops-organize", status: "installed" },
]);

describe("init: credentials", () => {
  it("uses MYDROPS_API_KEY after GET /me accepts it, asks nothing and saves nothing", async () => {
    const { d, out, asked } = fakeDeps({ env: { MYDROPS_API_KEY: GOOD_KEY } });
    assert.equal(await runInit(d, OPTS), EXIT.ok);
    assert.equal(asked.length, 0);
    assert.ok(out.some((l) => l.includes("mdk_…1234") && l.includes("MYDROPS_API_KEY")), out.join("\n"));
    assert.ok(out.some((l) => l.includes("Signed in as Ada (ada@localhost)")));
    assert.ok(!existsSync(configPath(d.home)) || readConfig(d.home).apiKey === undefined);
  });

  it("stops with exit 1 when MyDrops refuses the key in MYDROPS_API_KEY", async () => {
    const { d, err } = fakeDeps({ env: { MYDROPS_API_KEY: "mdk_bad_notarealkey0000" } });
    assert.equal(await runInit(d, OPTS), EXIT.error);
    assert.match(err.join("\n"), /refused/);
  });

  it("keeps saved credentials that still work, and points --key at login", async () => {
    const { d, out, asked, opened } = fakeDeps();
    saveConfig(d.home, { apiKey: GOOD_KEY });
    assert.equal(await runInit(d, { ...OPTS, key: true }), EXIT.ok);
    assert.equal(asked.length, 0);
    assert.equal(opened.length, 0);
    assert.ok(out.some((l) => l.includes("mydrops login --key")));
  });

  it("with nothing saved, signs in with the browser, checks GET /me, and saves the tokens outside the project", async () => {
    const { d, out, opened, seen } = fakeDeps();
    assert.equal(await runInit(d, OPTS), EXIT.ok);
    assert.equal(opened.length, 1);
    assert.match(opened[0]!, /^https:\/\/mydrops\.io\/api\/auth\/oauth2\/authorize\?/);
    const c = readConfig(d.home);
    assert.deepEqual([c.accessToken, c.refreshToken, c.clientId, c.site, c.apiKey], ["at1", "rt1", "cid-new", "https://mydrops.io", undefined]);
    assert.equal(c.tokenEndpoint, "https://mydrops.io/api/auth/oauth2/token");
    const me = seen.findIndex((s) => s.path === "/me");
    assert.ok(me > seen.findIndex((s) => s.path.endsWith("/token")));
    assert.ok(out.some((l) => /Signed in\. Saved to ~\/\.mydrops\/config\.json/.test(l)));
    assert.ok(!existsSync(path.join(d.cwd, ".mydrops")));
    if (process.platform !== "win32") assert.equal(statSync(configPath(d.home)).mode & 0o777, 0o600);
  });

  it("saves nothing when GET /me refuses the new sign-in", async () => {
    const { d, err } = fakeDeps({ routes: [(s) => (s.path.endsWith("/oauth2/token") ? json(200, { access_token: "at-bad", refresh_token: "rt" }) : undefined)] });
    assert.equal(await runInit(d, OPTS), EXIT.error);
    assert.equal(readConfig(d.home).accessToken, undefined);
    assert.match(err.join("\n"), /did not accept/);
  });

  it("signs in again when the saved sign-in no longer works", async () => {
    const { d, out, opened } = fakeDeps({ routes: [(s) => (s.path.endsWith("/oauth2/token") && s.body?.includes("refresh_token=rt-dead") ? json(400, { error: "invalid_grant" }) : undefined)] });
    saveConfig(d.home, { accessToken: "expired", refreshToken: "rt-dead", clientId: "cid-old", site: "https://mydrops.io", tokenEndpoint: "https://mydrops.io/api/auth/oauth2/token" });
    assert.equal(await runInit(d, OPTS), EXIT.ok);
    assert.ok(out.some((l) => /no longer works/.test(l)));
    assert.equal(new URL(opened[0]!).searchParams.get("client_id"), "cid-old");
    assert.equal(readConfig(d.home).accessToken, "at1");
  });

  it("--key asks for the key hidden, checks it and saves it", async () => {
    const { d, asked } = fakeDeps({ answers: [`  ${GOOD_KEY}  `] });
    assert.equal(await runInit(d, { ...OPTS, key: true }), EXIT.ok);
    assert.deepEqual(asked, [{ q: "Paste your MyDrops API key: ", hidden: true }]);
    assert.equal(readConfig(d.home).apiKey, GOOD_KEY);
  });

  it("--key without a terminal reads the key from stdin", async () => {
    const { d } = fakeDeps({ interactive: false, browser: false, stdin: `${GOOD_KEY}\n` });
    assert.equal(await runInit(d, { ...OPTS, key: true }), EXIT.ok);
    assert.equal(readConfig(d.home).apiKey, GOOD_KEY);
  });

  it("does not save a key MyDrops refuses, or one that is not a key", async () => {
    const refused = fakeDeps({ answers: ["mdk_bad_notarealkey0000"] });
    assert.equal(await runInit(refused.d, { ...OPTS, key: true }), EXIT.error);
    assert.equal(readConfig(refused.d.home).apiKey, undefined);
    assert.match(refused.err.join("\n"), /refused that key/);
    const wrong = fakeDeps({ answers: ["sk-something"] });
    assert.equal(await runInit(wrong.d, { ...OPTS, key: true }), EXIT.error);
    assert.match(wrong.err.join("\n"), /start with mdk_/);
    assert.equal(wrong.seen.length, 0);
  });

  it("with no terminal and no browser, prints the three ways to set a key and exits 1", async () => {
    const { d, err, opened } = fakeDeps({ interactive: false, browser: false });
    assert.equal(await runInit(d, OPTS), EXIT.error);
    const text = err.join("\n");
    assert.match(text, /MYDROPS_API_KEY=mdk_your_key_here/);
    assert.match(text, /login --key < key\.txt/);
    assert.match(text, /npx -y mydrops@latest init/);
    assert.equal(opened.length, 0);
  });

  it("with a terminal but no browser, asks for a key instead", async () => {
    const { d, asked } = fakeDeps({ browser: false, answers: [GOOD_KEY] });
    assert.equal(await runInit(d, OPTS), EXIT.ok);
    assert.equal(asked[0]?.hidden, true);
  });
});

describe("init: skills", () => {
  it("installs through npx skills add mydrops-io/skills for every agent it finds, with a clean env", async () => {
    const r = fakeRunner((cmd) => (cmd === "npx" ? { stdout: INSTALLED } : {}));
    const { d, out, seen } = fakeDeps({ run: r.run, env: { MYDROPS_API_KEY: GOOD_KEY, npm_command: "exec", INIT_CWD: "/x", PATH: "/bin" } });
    mkdirSync(path.join(d.home, ".claude"));
    mkdirSync(path.join(d.home, ".codex"));
    assert.equal(await runInit(d, { ...OPTS, skills: true }), EXIT.ok);
    assert.equal(r.calls.length, 1);
    assert.deepEqual([r.calls[0]!.cmd, ...r.calls[0]!.args], ["npx", "-y", "skills", "add", "mydrops-io/skills", "--skill", "*", "--agent", "claude-code", "codex", "--global", "--yes", "--json"]);
    assert.deepEqual(r.calls[0]!.env, { MYDROPS_API_KEY: GOOD_KEY, PATH: "/bin" });
    assert.equal(r.calls[0]!.cwd, d.home);
    assert.ok(!seen.some((s) => s.url.includes("codeload.github.com")));
    assert.ok(out.includes("Installed 3 MyDrops skills for Claude Code, Codex with npx skills add mydrops-io/skills."), out.join("\n"));
    assert.deepEqual(readConfig(d.home).installed, ["claude-code", "codex"]);
  });

  it("--project installs into the project, without --global", async () => {
    const r = fakeRunner(() => ({ stdout: INSTALLED }));
    const { d } = fakeDeps({ run: r.run, env: { MYDROPS_API_KEY: GOOD_KEY } });
    mkdirSync(path.join(d.home, ".claude"));
    await runInit(d, { ...OPTS, skills: true, project: true });
    assert.ok(!r.calls[0]!.args.includes("--global"));
    assert.equal(r.calls[0]!.cwd, d.cwd);
  });

  it("when the installer fails, downloads mydrops-io/skills and copies them itself", async () => {
    const r = fakeRunner(() => ({ code: 1 }));
    const { d, out, seen } = fakeDeps({ run: r.run, env: { MYDROPS_API_KEY: GOOD_KEY } });
    mkdirSync(path.join(d.home, ".claude"));
    await runInit(d, { ...OPTS, skills: true });
    assert.ok(seen.some((s) => s.url === "https://codeload.github.com/mydrops-io/skills/tar.gz/refs/heads/main"));
    assert.ok(out.some((l) => /Could not download the skills/.test(l)), out.join("\n"));
  });

  it("copies a local --skills-from copy without the installer, and keeps someone else's skill of the same name", async () => {
    const r = fakeRunner();
    const { d, out } = fakeDeps({ run: r.run, env: { MYDROPS_API_KEY: GOOD_KEY } });
    mkdirSync(path.join(d.home, ".claude", "skills", "mydrops-find"), { recursive: true });
    writeFileSync(path.join(d.home, ".claude", "skills", "mydrops-find", "SKILL.md"), "mine");
    mkdirSync(path.join(d.home, ".codex"));
    await runInit(d, { ...OPTS, skills: true, skillsFrom: skillsDir() });
    assert.equal(r.calls.length, 0);
    assert.equal(readFileSync(path.join(d.home, ".claude", "skills", "mydrops-find", "SKILL.md"), "utf8"), "mine");
    assert.equal(readFileSync(path.join(d.home, ".agents", "skills", "mydrops-find", "SKILL.md"), "utf8"), OURS);
    assert.ok(out.some((l) => /mydrops-find as it was/.test(l)), out.join("\n"));
  });

  it("does not run the installer when a mydrops- skill from somewhere else is in the way", async () => {
    const r = fakeRunner(() => ({ stdout: INSTALLED }));
    const { d } = fakeDeps({ run: r.run, env: { MYDROPS_API_KEY: GOOD_KEY } });
    mkdirSync(path.join(d.home, ".claude", "skills", "mydrops-save"), { recursive: true });
    writeFileSync(path.join(d.home, ".claude", "skills", "mydrops-save", "SKILL.md"), "mine");
    await runInit(d, { ...OPTS, skills: true });
    assert.ok(!r.calls.some((c) => c.cmd === "npx"));
  });

  it("gives Devin Desktop the MCP server but no skills", async () => {
    const r = fakeRunner((cmd) => (cmd === "npx" ? { stdout: INSTALLED } : {}));
    const { d } = fakeDeps({ run: r.run, env: { MYDROPS_API_KEY: GOOD_KEY }, onPath: (c) => c === "devin" });
    mkdirSync(path.join(d.home, ".claude"));
    await runInit(d, ALL);
    const npx = r.calls.find((c) => c.cmd === "npx")!;
    assert.ok(npx.args.includes("claude-code") && !npx.args.includes("devin"));
    assert.ok(r.calls.some((c) => c.cmd === "devin"));
    assert.deepEqual(readConfig(d.home).installed, ["claude-code"]);
  });
});

describe("init: the MCP server", () => {
  it("adds the server to each agent with its CLI on PATH, writes Cursor's file, and says what to do next", async () => {
    const r = fakeRunner((cmd) => (cmd === "npx" ? { stdout: INSTALLED } : {}));
    const { d, out } = fakeDeps({ run: r.run, env: { MYDROPS_API_KEY: GOOD_KEY }, onPath: (c) => c === "claude" });
    for (const dir of [".claude", ".codex", ".cursor"]) mkdirSync(path.join(d.home, dir));
    assert.equal(await runInit(d, { ...OPTS, mcp: true }), EXIT.ok);
    assert.deepEqual(r.calls.map((c) => [c.cmd, ...c.args].join(" ")), ["claude mcp add --scope user --transport http mydrops https://mydrops.io/mcp"]);
    const text = out.join("\n");
    assert.match(text, /Added the MyDrops MCP server to Claude Code\. Next: run claude mcp login mydrops/);
    // Why a key user signs in again, once, and the key is in no agent's file or command line.
    assert.equal(out.filter((l) => l === WHY_SIGN_IN.key).length, 1, text);
    assert.ok(WHY_SIGN_IN.key.includes("plain text"));
    assert.ok(!r.calls.some((c) => c.args.join(" ").includes(GOOD_KEY)));
    assert.ok(!readFileSync(path.join(d.home, ".cursor", "mcp.json"), "utf8").includes(GOOD_KEY));
    assert.match(text, /Codex: the codex command is not on your PATH\. Add MyDrops later with: codex mcp add mydrops --url https:\/\/mydrops\.io\/mcp/);
    assert.match(text, /Added the MyDrops MCP server to Cursor/);
    assert.deepEqual(JSON.parse(readFileSync(path.join(d.home, ".cursor", "mcp.json"), "utf8")), { mcpServers: { mydrops: { url: "https://mydrops.io/mcp" } } });
    assert.deepEqual(readConfig(d.home).mcp, ["claude-code", "cursor"]);
  });

  it("points the server at MYDROPS_API_URL's site", async () => {
    const r = fakeRunner();
    const { d } = fakeDeps({ run: r.run, env: { MYDROPS_API_KEY: GOOD_KEY, MYDROPS_API_URL: "https://staging.example.test/api/v1" }, onPath: () => true, routes: [] });
    mkdirSync(path.join(d.home, ".claude"));
    await runInit(d, { ...OPTS, mcp: true });
    assert.equal(r.calls[0]!.args.at(-1), "https://staging.example.test/mcp");
  });

  it("--agent limits init to the agents named", async () => {
    const r = fakeRunner(() => ({ stdout: INSTALLED }));
    const { d } = fakeDeps({ run: r.run, env: { MYDROPS_API_KEY: GOOD_KEY }, onPath: () => true });
    for (const dir of [".claude", ".codex"]) mkdirSync(path.join(d.home, dir));
    await runInit(d, { ...ALL, agents: ["codex"] });
    assert.deepEqual(r.calls.map((c) => c.cmd), ["npx", "codex"]);
    assert.ok(r.calls[0]!.args.includes("codex") && !r.calls[0]!.args.includes("claude-code"));
  });

  it("--no-skills and --no-mcp leave the agents alone", async () => {
    const r = fakeRunner();
    const { d, out } = fakeDeps({ run: r.run, env: { MYDROPS_API_KEY: GOOD_KEY }, onPath: () => true });
    mkdirSync(path.join(d.home, ".claude"));
    await runInit(d, OPTS);
    assert.equal(r.calls.length, 0);
    assert.ok(!out.some((l) => /No coding agent found/.test(l)));
  });
});

describe("init: the end", () => {
  it("ends with three things to try in the agent when it set something up for one", async () => {
    const r = fakeRunner((cmd) => (cmd === "npx" ? { stdout: INSTALLED } : {}));
    const { d, out } = fakeDeps({ run: r.run, env: { MYDROPS_API_KEY: GOOD_KEY } });
    mkdirSync(path.join(d.home, ".claude"));
    assert.equal(await runInit(d, ALL), EXIT.ok);
    const i = out.indexOf("Try it in your agent:");
    assert.ok(i > 0, out.join("\n"));
    assert.equal(out.slice(i + 1, i + 4).filter((l) => l.startsWith('  "')).length, 3);
  });

  it("says so when it finds no agent, and suggests the terminal instead of the agent", async () => {
    const { d, out } = fakeDeps({ env: { MYDROPS_API_KEY: GOOD_KEY } });
    assert.equal(await runInit(d, ALL), EXIT.ok);
    assert.ok(out.some((l) => /No coding agent found/.test(l)));
    assert.ok(!out.includes("Try it in your agent:"));
    assert.ok(out.some((l) => l.includes('npx -y mydrops@latest search "onboarding screens"')), out.join("\n"));
  });

  it("with --no-skills and --no-mcp, does not print things to try in the agent", async () => {
    const { d, out } = fakeDeps({ env: { MYDROPS_API_KEY: GOOD_KEY } });
    mkdirSync(path.join(d.home, ".claude"));
    assert.equal(await runInit(d, OPTS), EXIT.ok);
    assert.ok(!out.includes("Try it in your agent:"));
  });

  it("when the MCP server could not be added and no skills went in, does not print things to try in the agent", async () => {
    const { d, out } = fakeDeps({ env: { MYDROPS_API_KEY: GOOD_KEY }, onPath: () => false });
    mkdirSync(path.join(d.home, ".codex"));
    assert.equal(await runInit(d, { ...OPTS, mcp: true }), EXIT.ok);
    assert.ok(!out.includes("Try it in your agent:"));
  });
});
