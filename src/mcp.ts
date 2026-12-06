// Adds the remote MyDrops MCP server to the agents init finds, in its sign-in form: only the URL,
// no key. Each agent signs in with OAuth itself the first time it uses it. An entry named
// "mydrops" that is already there is left as it was.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Agent } from "./agents.ts";
import type { Env, Runner } from "./runner.ts";

export const MCP_NAME = "mydrops";

interface McpSpec {
  /** The agent's own CLI, which adds the server. */
  cli?: string;
  add?: (url: string) => string[];
  /** Or the agent's JSON file init merges the server into, and the entry it writes there. */
  file?: (home: string) => string;
  entry?: (url: string) => Record<string, unknown>;
  /** Whether a server named mydrops is already in the agent's user configuration. */
  present: (home: string, env: Env) => boolean;
  /** What the person does next to sign the agent in. */
  next: string;
}

function readText(file: string): string | null {
  try {
    return existsSync(file) ? readFileSync(file, "utf8") : null;
  } catch {
    return null;
  }
}

/** A JSON file's `<key>.mydrops`, read leniently: a file that is not plain JSON is searched as text. */
function jsonHas(files: string[], key: string): boolean {
  for (const f of files) {
    const text = readText(f);
    if (text === null) continue;
    try {
      const o = JSON.parse(text) as Record<string, Record<string, unknown> | undefined>;
      if (o?.[key] && typeof o[key] === "object" && MCP_NAME in o[key]!) return true;
    } catch {
      if (new RegExp(`"${MCP_NAME}"\\s*:`).test(text)) return true;
    }
  }
  return false;
}

const codexHome = (home: string, env: Env) => env.CODEX_HOME || path.join(home, ".codex");
const opencodeDir = (home: string) => path.join(home, ".config", "opencode");

const SPECS: Record<string, McpSpec> = {
  "claude-code": {
    cli: "claude",
    add: (url) => ["mcp", "add", "--scope", "user", "--transport", "http", MCP_NAME, url],
    present: (home) => jsonHas([path.join(home, ".claude.json")], "mcpServers"),
    next: "run claude mcp login mydrops to sign in (or /mcp inside a Claude Code session).",
  },
  codex: {
    cli: "codex",
    add: (url) => ["mcp", "add", MCP_NAME, "--url", url],
    present: (home, env) => /^\s*\[mcp_servers\.("?)mydrops\1\]/m.test(readText(path.join(codexHome(home, env), "config.toml")) ?? ""),
    next: "run codex mcp login mydrops to sign in.",
  },
  "gemini-cli": {
    cli: "gemini",
    add: (url) => ["mcp", "add", "-s", "user", "--transport", "http", MCP_NAME, url],
    present: (home) => jsonHas([path.join(home, ".gemini", "settings.json")], "mcpServers"),
    next: "in Gemini CLI, run /mcp auth mydrops to sign in.",
  },
  opencode: {
    cli: "opencode",
    add: (url) => ["mcp", "add", MCP_NAME, "--url", url, "--global"],
    present: (home) => jsonHas(["opencode.json", "opencode.jsonc", "config.json"].map((f) => path.join(opencodeDir(home), f)), "mcp"),
    next: "run opencode mcp auth mydrops to sign in.",
  },
  "antigravity-cli": {
    cli: "agy",
    add: (url) => ["mcp", "add", "--type", "http", MCP_NAME, url],
    present: () => false,
    next: "run /mcp in agy and choose Authenticate.",
  },
  devin: {
    cli: "devin",
    add: (url) => ["mcp", "add", "-s", "user", MCP_NAME, url],
    present: () => false,
    next: "run devin mcp login mydrops to sign in.",
  },
  cursor: {
    file: (home) => path.join(home, ".cursor", "mcp.json"),
    entry: (url) => ({ url }),
    present: (home) => jsonHas([path.join(home, ".cursor", "mcp.json")], "mcpServers"),
    next: "in Cursor's settings, open MCP and sign in to mydrops.",
  },
  "github-copilot": {
    file: (home) => path.join(home, ".copilot", "mcp-config.json"),
    entry: (url) => ({ type: "http", url }),
    present: (home) => jsonHas([path.join(home, ".copilot", "mcp-config.json")], "mcpServers"),
    next: "Authenticate MyDrops in the MCP list.",
  },
};

/** The command that adds the server for an agent, as a person would type it. */
export function addCommand(agentId: string, url: string): string | null {
  const s = SPECS[agentId];
  return s?.cli && s.add ? [s.cli, ...s.add(url)].join(" ") : null;
}

/** Add mydrops under mcpServers in an agent's JSON file, keeping everything else in it. */
export function mergeServer(file: string, entry: Record<string, unknown>): "added" | "present" | "unreadable" {
  const text = readText(file);
  let config: { mcpServers?: Record<string, unknown>; [k: string]: unknown } = {};
  if (text !== null && text.trim()) {
    try {
      config = JSON.parse(text);
    } catch {
      return /"mydrops"\s*:/.test(text) ? "present" : "unreadable";
    }
    if (!config || typeof config !== "object" || Array.isArray(config)) return "unreadable";
  }
  const servers = config.mcpServers && typeof config.mcpServers === "object" ? config.mcpServers : {};
  if (MCP_NAME in servers) return "present";
  config.mcpServers = { ...servers, [MCP_NAME]: entry };
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
  return "added";
}

export type McpStatus = "added" | "present" | "no-cli" | "failed" | "unsupported";

export interface McpResult {
  agent: Agent;
  status: McpStatus;
  lines: string[];
}

export interface McpDeps {
  home: string;
  env: Env;
  run: Runner;
  onPath: (cmd: string) => boolean;
}

const firstLine = (s: string) => s.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "";

/** Add the server to one agent; the lines say what happened and what to do next. */
export async function addMcp(agent: Agent, url: string, deps: McpDeps): Promise<McpResult> {
  const s = SPECS[agent.id];
  const done = (status: McpStatus, lines: string[]): McpResult => ({ agent, status, lines });
  if (!s) return done("unsupported", [`${agent.name}: add ${url} as a remote MCP server in its settings.`]);
  if (s.present(deps.home, deps.env)) return done("present", [`${agent.name} already has an MCP server named mydrops, so it was left as it was.`]);
  if (s.file && s.entry) {
    const file = s.file(deps.home);
    const entry = s.entry(url);
    const r = mergeServer(file, entry);
    if (r === "present") return done("present", [`${agent.name} already has an MCP server named mydrops, so it was left as it was.`]);
    if (r === "unreadable") return done("failed", [`${agent.name}: ${file} is not plain JSON, so it was left as it was. Add "mydrops": ${JSON.stringify(entry)} under mcpServers yourself.`]);
    return done("added", [`Added the MyDrops MCP server to ${agent.name}. Next: ${s.next}`]);
  }
  if (!s.cli || !s.add) return done("unsupported", [`${agent.name}: add ${url} as a remote MCP server in its settings.`]);
  const typed = addCommand(agent.id, url)!;
  if (!deps.onPath(s.cli)) return done("no-cli", [`${agent.name}: the ${s.cli} command is not on your PATH. Add MyDrops later with: ${typed}`]);
  const r = await deps.run(s.cli, s.add(url), { env: deps.env, timeoutMs: 120_000 });
  const said = `${r.stdout}\n${r.stderr}`;
  if (r.code !== 0 && /already (exists|configured)/i.test(said)) return done("present", [`${agent.name} already has an MCP server named mydrops, so it was left as it was.`]);
  if (r.code !== 0) {
    const why = firstLine(r.stderr) || firstLine(r.stdout) || `exit code ${r.code}`;
    return done("failed", [`${agent.name}: ${s.cli} could not add the server (${why}). Add it yourself with: ${typed}`]);
  }
  return done("added", [`Added the MyDrops MCP server to ${agent.name}. Next: ${s.next}`]);
}
