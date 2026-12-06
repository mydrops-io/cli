// The coding agents init sets up, and where each reads skills from.
// Codex, Gemini CLI and GitHub Copilot share ~/.agents/skills, so it is written once.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";

import type { Env } from "./runner.ts";

export interface Agent {
  id: string;
  name: string;
  /** The global skills folder. */
  dir: string;
  /** The skills folder inside a project. */
  projectDir: string;
  /** The global folder `npx skills add -g` writes for this agent. */
  installerDir: string;
  /** Whether the skills installer knows this agent; false for an agent that only gets the MCP server. */
  skills: boolean;
}

interface AgentSpec {
  id: string;
  name: string;
  /** The folders whose presence means the agent is installed. */
  homes: (home: string, env: Env) => string[];
  /** A program on PATH that also means it is installed. */
  bin?: string;
  skills?: false;
  dir: (home: string) => string;
  projectDir: string;
  installerDir: (home: string) => string;
}

const SHARED = (home: string) => path.join(home, ".agents", "skills");
const opencode = (home: string) => path.join(home, ".config", "opencode");

const AGENTS: AgentSpec[] = [
  { id: "claude-code", name: "Claude Code", homes: (h) => [path.join(h, ".claude")], dir: (h) => path.join(h, ".claude", "skills"), projectDir: path.join(".claude", "skills"), installerDir: (h) => path.join(h, ".claude", "skills") },
  { id: "cursor", name: "Cursor", homes: (h) => [path.join(h, ".cursor")], dir: (h) => path.join(h, ".cursor", "skills"), projectDir: path.join(".agents", "skills"), installerDir: (h) => path.join(h, ".cursor", "skills") },
  { id: "codex", name: "Codex", homes: (h, env) => [env.CODEX_HOME || path.join(h, ".codex")], dir: SHARED, projectDir: path.join(".agents", "skills"), installerDir: SHARED },
  { id: "gemini-cli", name: "Gemini CLI", homes: (h) => [path.join(h, ".gemini")], dir: SHARED, projectDir: path.join(".agents", "skills"), installerDir: (h) => path.join(h, ".gemini", "skills") },
  { id: "github-copilot", name: "GitHub Copilot", homes: (h) => [path.join(h, ".copilot")], dir: SHARED, projectDir: path.join(".agents", "skills"), installerDir: (h) => path.join(h, ".copilot", "skills") },
  { id: "opencode", name: "OpenCode", homes: (h) => [opencode(h)], dir: (h) => path.join(opencode(h), "skills"), projectDir: path.join(".agents", "skills"), installerDir: (h) => path.join(opencode(h), "skills") },
  {
    id: "antigravity-cli",
    name: "Antigravity CLI",
    homes: (h) => [path.join(h, ".gemini", "antigravity-cli")],
    bin: "agy",
    dir: (h) => path.join(h, ".gemini", "config", "skills"),
    projectDir: path.join(".agents", "skills"),
    installerDir: (h) => path.join(h, ".gemini", "config", "skills"),
  },
  // Devin Desktop (formerly Windsurf) gets the MCP server only: the skills installer has no id for it.
  {
    id: "devin",
    name: "Devin Desktop",
    homes: (h, env) => [path.join(h, ".config", "devin"), ...(env.APPDATA ? [path.join(env.APPDATA, "devin")] : [])],
    bin: "devin",
    skills: false,
    dir: (h) => path.join(h, ".config", "devin", "skills"),
    projectDir: path.join(".agents", "skills"),
    installerDir: (h) => path.join(h, ".config", "devin", "skills"),
  },
];

export const AGENT_IDS = AGENTS.map((a) => a.id);
export const AGENT_NAMES = AGENTS.map((a) => a.name);

const toAgent = (a: AgentSpec, home: string): Agent => ({ id: a.id, name: a.name, dir: a.dir(home), projectDir: a.projectDir, installerDir: a.installerDir(home), skills: a.skills !== false });

/** The agents whose home folder exists, or whose program is on PATH. */
export function detectAgents(home: string, env: Env, onPath: (cmd: string) => boolean = () => false): Agent[] {
  return AGENTS.filter((a) => a.homes(home, env).some((d) => existsSync(d)) || (a.bin !== undefined && onPath(a.bin))).map((a) => toAgent(a, home));
}

/** The agents named with --agent, found or not, in the usual order. */
export function namedAgents(ids: string[], home: string): Agent[] {
  return AGENTS.filter((a) => ids.includes(a.id)).map((a) => toAgent(a, home));
}

/** One folder per place to write, with the agents that read it. */
export function installTargets(agents: Agent[], o: { project: string | null }): { dir: string; agents: string[] }[] {
  const out: { dir: string; agents: string[] }[] = [];
  for (const a of agents) {
    const dir = o.project ? path.join(o.project, a.projectDir) : a.dir;
    const t = out.find((x) => x.dir === dir);
    if (t) t.agents.push(a.name);
    else out.push({ dir, agents: [a.name] });
  }
  return out;
}

export const SKILLS_SOURCE = "source: https://github.com/mydrops-io/skills";
export const SKILL_PREFIX = "mydrops-";

/** Whether the skill folder at `dir` was installed from mydrops-io/skills. */
export function ours(dir: string): boolean {
  const file = path.join(dir, "SKILL.md");
  return existsSync(file) && readFileSync(file, "utf8").includes(SKILLS_SOURCE);
}

/**
 * Copy every <name>/ in `source` that has a SKILL.md into `dest`. A folder already there is
 * replaced only when it came from mydrops-io/skills; anyone else's skill of the same name is kept.
 */
export function installSkills(source: string, dest: string): { installed: string[]; kept: string[] } {
  const names = readdirSync(source)
    .filter((n) => statSync(path.join(source, n)).isDirectory() && existsSync(path.join(source, n, "SKILL.md")))
    .sort();
  mkdirSync(dest, { recursive: true });
  const installed: string[] = [];
  const kept: string[] = [];
  for (const n of names) {
    const target = path.join(dest, n);
    if (existsSync(target) && !ours(target)) {
      kept.push(n);
      continue;
    }
    rmSync(target, { recursive: true, force: true });
    cpSync(path.join(source, n), target, { recursive: true });
    installed.push(n);
  }
  return { installed, kept };
}

/** mydrops-<task> folders in these places that did not come from mydrops-io/skills. */
export function foreignSkills(dirs: string[]): string[] {
  const out: string[] = [];
  for (const d of new Set(dirs)) {
    if (!existsSync(d)) continue;
    for (const n of readdirSync(d)) {
      const p = path.join(d, n);
      if (n.startsWith(SKILL_PREFIX) && existsSync(path.join(p, "SKILL.md")) && !ours(p)) out.push(p);
    }
  }
  return out;
}
