import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { namedAgents } from "../../src/agents.ts";
import { addCommand, addMcp, mergeServer } from "../../src/mcp.ts";
import { fakeRunner, temp } from "./fake.ts";

const URL_ = "https://mydrops.io/mcp";
const agent = (id: string, home: string) => namedAgents([id], home)[0]!;

describe("addCommand", () => {
  it("is each agent's own sign-in form of the remote server", () => {
    assert.equal(addCommand("claude-code", URL_), "claude mcp add --scope user --transport http mydrops https://mydrops.io/mcp");
    assert.equal(addCommand("codex", URL_), "codex mcp add mydrops --url https://mydrops.io/mcp");
    assert.equal(addCommand("gemini-cli", URL_), "gemini mcp add -s user --transport http mydrops https://mydrops.io/mcp");
    assert.equal(addCommand("opencode", URL_), "opencode mcp add mydrops --url https://mydrops.io/mcp --global");
    assert.equal(addCommand("antigravity-cli", URL_), "agy mcp add --type http mydrops https://mydrops.io/mcp");
    assert.equal(addCommand("devin", URL_), "devin mcp add -s user mydrops https://mydrops.io/mcp");
    assert.equal(addCommand("cursor", URL_), null);
  });
});

describe("addMcp", () => {
  it("runs the agent's CLI when it is on PATH, and says how to sign in next", async () => {
    const home = temp("md-home-");
    const r = fakeRunner();
    const res = await addMcp(agent("claude-code", home), URL_, { home, env: {}, run: r.run, onPath: (c) => c === "claude" });
    assert.equal(res.status, "added");
    assert.deepEqual(r.calls.map((c) => [c.cmd, ...c.args].join(" ")), ["claude mcp add --scope user --transport http mydrops https://mydrops.io/mcp"]);
    assert.match(res.lines.join("\n"), /claude mcp login mydrops/);
  });

  it("prints each agent's next step", async () => {
    const home = temp("md-home-");
    const r = fakeRunner();
    const next = async (id: string) => (await addMcp(agent(id, home), URL_, { home, env: {}, run: r.run, onPath: () => true })).lines.join("\n");
    assert.match(await next("codex"), /codex mcp login mydrops/);
    assert.match(await next("gemini-cli"), /\/mcp auth mydrops/);
    assert.match(await next("opencode"), /opencode mcp auth mydrops/);
    assert.match(await next("devin"), /devin mcp login mydrops/);
    assert.match(await next("antigravity-cli"), /run \/mcp in agy and choose Authenticate/);
  });

  it("leaves a server that is already there, read from the agent's own config", async () => {
    const home = temp("md-home-");
    writeFileSync(path.join(home, ".claude.json"), JSON.stringify({ mcpServers: { mydrops: { type: "http", url: "https://elsewhere.test/mcp" } } }));
    mkdirSync(path.join(home, ".codex"));
    writeFileSync(path.join(home, ".codex", "config.toml"), '[mcp_servers.mydrops]\nurl = "https://mydrops.io/mcp"\n');
    const r = fakeRunner();
    const deps = { home, env: {}, run: r.run, onPath: () => true };
    assert.equal((await addMcp(agent("claude-code", home), URL_, deps)).status, "present");
    assert.equal((await addMcp(agent("codex", home), URL_, deps)).status, "present");
    assert.equal(r.calls.length, 0);
  });

  it("reads 'already exists' from the CLI as present", async () => {
    const home = temp("md-home-");
    const r = fakeRunner(() => ({ code: 1, stderr: "MCP server mydrops already exists in user config" }));
    assert.equal((await addMcp(agent("gemini-cli", home), URL_, { home, env: {}, run: r.run, onPath: () => true })).status, "present");
  });

  it("without the CLI on PATH, prints the command to run later and runs nothing", async () => {
    const home = temp("md-home-");
    const r = fakeRunner();
    const res = await addMcp(agent("codex", home), URL_, { home, env: {}, run: r.run, onPath: () => false });
    assert.equal(res.status, "no-cli");
    assert.match(res.lines[0]!, /codex mcp add mydrops --url https:\/\/mydrops\.io\/mcp/);
    assert.equal(r.calls.length, 0);
  });

  it("names the failure and the command when the CLI refuses", async () => {
    const home = temp("md-home-");
    const r = fakeRunner(() => ({ code: 2, stderr: "\nerror: unknown option\n" }));
    const res = await addMcp(agent("opencode", home), URL_, { home, env: {}, run: r.run, onPath: () => true });
    assert.equal(res.status, "failed");
    assert.match(res.lines[0]!, /unknown option/);
    assert.match(res.lines[0]!, /opencode mcp add mydrops/);
  });

  it("merges mydrops into Cursor's mcp.json and Copilot's mcp-config.json, keeping the rest", async () => {
    const home = temp("md-home-");
    mkdirSync(path.join(home, ".cursor"));
    writeFileSync(path.join(home, ".cursor", "mcp.json"), JSON.stringify({ mcpServers: { other: { url: "https://other.test" } }, extra: 1 }));
    const r = fakeRunner();
    const deps = { home, env: {}, run: r.run, onPath: () => true };
    const cursor = await addMcp(agent("cursor", home), URL_, deps);
    assert.equal(cursor.status, "added");
    assert.deepEqual(JSON.parse(readFileSync(path.join(home, ".cursor", "mcp.json"), "utf8")), { mcpServers: { other: { url: "https://other.test" }, mydrops: { url: URL_ } }, extra: 1 });
    const copilot = await addMcp(agent("github-copilot", home), URL_, deps);
    assert.equal(copilot.status, "added");
    assert.deepEqual(JSON.parse(readFileSync(path.join(home, ".copilot", "mcp-config.json"), "utf8")), { mcpServers: { mydrops: { type: "http", url: URL_ } } });
    assert.match(copilot.lines.join("\n"), /Authenticate MyDrops in the MCP list/);
    assert.equal((await addMcp(agent("cursor", home), URL_, deps)).status, "present");
    assert.equal(r.calls.length, 0);
  });
});

describe("mergeServer", () => {
  it("never rewrites a file it cannot read as JSON", () => {
    const file = path.join(temp("md-home-"), "mcp.json");
    writeFileSync(file, "{ // a comment\n }");
    assert.equal(mergeServer(file, { url: URL_ }), "unreadable");
    assert.equal(readFileSync(file, "utf8"), "{ // a comment\n }");
    writeFileSync(file, '{ // a comment\n "mydrops": {} }');
    assert.equal(mergeServer(file, { url: URL_ }), "present");
  });
});
