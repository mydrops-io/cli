// mydrops init: credentials once, then the MyDrops skills and the MCP server into every coding
// agent found. No step asks for approval; anything already there from someone else is left alone.
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { AGENT_NAMES, detectAgents, foreignSkills, installSkills, installTargets, namedAgents } from "./agents.ts";
import type { Agent } from "./agents.ts";
import { apiBase, mcpUrl } from "./api.ts";
import { ENV_KEY, credentialsFrom, maskKey, readConfig, saveConfig } from "./config.ts";
import type { Deps } from "./deps.ts";
import { EXIT } from "./deps.ts";
import { whoLine } from "./format.ts";
import { addMcp } from "./mcp.ts";
import { keysPage, meWith, signIn } from "./signin.ts";
import { SKILLS_REPO, cleanEnv, parseInstalled, skillsAddArgs } from "./skills-add.ts";
import { SKILLS_ARCHIVE, extractSkills } from "./tarball.ts";

export interface InitOptions {
  key: boolean;
  /** Install the skills into the current project's folders instead of the global ones. */
  project: boolean;
  skills: boolean;
  mcp: boolean;
  /** Only these agents (ids), found or not. Empty: every agent found. */
  agents: string[];
  /** A local copy of mydrops-io/skills (the repository, or its skills/ folder) instead of GitHub. */
  skillsFrom?: string;
}

export const TRY_LINES = [
  "Try it in your agent:",
  '  "What did I save about onboarding screens?"',
  '  "Save this page to MyDrops in my Research project: <a link>"',
  '  "Tidy my MyDrops library: list the drops with no tags and suggest some, before you change anything."',
];

/**
 * Why each agent signs in by itself after init added the server: the server is added in its
 * sign-in form (OAuth), so no key or token is copied into an agent's settings file or command line.
 */
export const WHY_SIGN_IN = {
  key: "Each agent asks you to sign in to MyDrops once, in its own browser window: init keeps your key out of their settings files, where it would sit in plain text.",
  browser: "Each agent asks you to sign in to MyDrops once, in its own browser window: your sign-in here is for this terminal only.",
};

/** MYDROPS_API_KEY, then saved credentials, each checked with GET /me; else a new sign-in. */
async function setUpCredentials(deps: Deps, opts: InitOptions): Promise<boolean> {
  const envKey = deps.env[ENV_KEY]?.trim();
  if (envKey) {
    const me = await meWith({ kind: "key", apiKey: envKey, source: ENV_KEY }, deps);
    if (!me) {
      deps.err(`MyDrops refused the key ${maskKey(envKey)} in ${ENV_KEY}. Set it to a key from Settings, AI apps (${keysPage(deps)}).`);
      return false;
    }
    deps.out(`Using the key ${maskKey(envKey)} from ${ENV_KEY}.`);
    deps.out(whoLine(me));
    return true;
  }
  const saved = credentialsFrom({}, readConfig(deps.home));
  if (saved) {
    const me = await meWith(saved, deps);
    if (me) {
      deps.out(saved.kind === "key" ? `Using your saved key ${maskKey(saved.apiKey)}.` : "Using your saved browser sign-in.");
      deps.out(whoLine(me));
      if (opts.key) deps.out("To use another key, run: mydrops login --key");
      return true;
    }
    deps.out("Your saved sign-in no longer works, so sign in again.");
  }
  return signIn(deps, { key: opts.key });
}

async function skillsSource(deps: Deps, opts: InitOptions): Promise<string | null> {
  if (opts.skillsFrom) {
    const from = path.resolve(deps.cwd, opts.skillsFrom);
    const inner = path.join(from, "skills");
    return existsSync(inner) ? inner : from;
  }
  try {
    const res = await deps.fetch(SKILLS_ARCHIVE);
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const dir = mkdtempSync(path.join(tmpdir(), "mydrops-skills-"));
    const files = extractSkills(Buffer.from(await res.arrayBuffer()), dir);
    if (!files.length) throw new Error("the archive held no skills");
    return dir;
  } catch (e) {
    deps.out(`Could not download the skills (${(e as Error).message}). Install them later with: npx skills add ${SKILLS_REPO}`);
    return null;
  }
}

const plural = (k: number, word: string) => `${k} ${word}${k === 1 ? "" : "s"}`;

/**
 * Install with `npx skills add mydrops-io/skills`, so `npx skills update` keeps them current.
 * Skipped for a local --skills-from copy, and when a mydrops-<task> folder from somewhere else is
 * in the way, since that installer replaces folders of the same name. False means copy instead.
 */
async function viaInstaller(agents: Agent[], targets: { dir: string }[], deps: Deps, opts: InitOptions): Promise<boolean> {
  if (opts.skillsFrom) return false;
  const places = [...targets.map((t) => t.dir), ...(opts.project ? [] : [...agents.map((a) => a.installerDir), path.join(deps.home, ".agents", "skills")])];
  if (foreignSkills(places).length) return false;
  const r = await deps.run("npx", skillsAddArgs(agents.map((a) => a.id), !opts.project), {
    env: cleanEnv(deps.env),
    cwd: opts.project ? deps.cwd : deps.home,
    timeoutMs: 180_000,
  });
  const names = r.code === 0 ? parseInstalled(r.stdout) : null;
  if (!names?.length) return false;
  deps.out(`Installed ${plural(names.length, "MyDrops skill")} for ${agents.map((a) => a.name).join(", ")} with npx skills add ${SKILLS_REPO}.`);
  return true;
}

async function installSkillsFor(agents: Agent[], deps: Deps, opts: InitOptions): Promise<boolean> {
  const targets = installTargets(agents, { project: opts.project ? deps.cwd : null });
  if (await viaInstaller(agents, targets, deps, opts)) return true;
  const source = await skillsSource(deps, opts);
  if (!source) return false;
  for (const t of targets) {
    const r = installSkills(source, t.dir);
    deps.out(`Installed ${plural(r.installed.length, "MyDrops skill")} for ${t.agents.join(", ")} in ${t.dir}.`);
    for (const name of r.kept) deps.out(`Left ${path.join(t.dir, name)} as it was: a skill of that name from somewhere else is already there.`);
  }
  return true;
}

export async function runInit(deps: Deps, opts: InitOptions): Promise<number> {
  if (!(await setUpCredentials(deps, opts))) return EXIT.error;
  let agents: Agent[] = [];
  if (opts.skills || opts.mcp) {
    agents = opts.agents.length ? namedAgents(opts.agents, deps.home) : detectAgents(deps.home, deps.env, deps.onPath);
    if (!agents.length) deps.out(`No coding agent found (${AGENT_NAMES.join(", ")}). The mydrops command works from this terminal too.`);
  }
  let setUp = false;
  const forSkills = agents.filter((a) => a.skills);
  if (forSkills.length && opts.skills && (await installSkillsFor(forSkills, deps, opts))) {
    saveConfig(deps.home, { installed: forSkills.map((a) => a.id) });
    setUp = true;
  }
  if (agents.length && opts.mcp) {
    const url = mcpUrl(apiBase(deps.env));
    const withServer: string[] = [];
    let added = false;
    for (const a of agents) {
      const r = await addMcp(a, url, { home: deps.home, env: deps.env, run: deps.run, onPath: deps.onPath });
      for (const l of r.lines) deps.out(l);
      if (r.status === "added" || r.status === "present") withServer.push(a.id);
      if (r.status === "added") added = true;
    }
    if (added) deps.out(deps.env[ENV_KEY]?.trim() || readConfig(deps.home).apiKey ? WHY_SIGN_IN.key : WHY_SIGN_IN.browser);
    saveConfig(deps.home, { mcp: withServer });
    if (withServer.length) setUp = true;
  }
  deps.out("");
  if (setUp) for (const l of TRY_LINES) deps.out(l);
  else deps.out('Try it here: npx -y mydrops@latest search "onboarding screens"');
  return EXIT.ok;
}
