// Installs the skills with the skills installer (`npx skills add`), the same command a person
// would type. That installer tells skills.sh which skills were installed from a public repo, so
// each install counts on the skill's page there; DISABLE_TELEMETRY or DO_NOT_TRACK turns that off.
import type { Env } from "./runner.ts";

export const SKILLS_REPO = "mydrops-io/skills";

/** npx arguments: every skill in mydrops-io/skills, for these agents, without prompts, as JSON. */
export function skillsAddArgs(agentIds: string[], global: boolean): string[] {
  return ["-y", "skills", "add", SKILLS_REPO, "--skill", "*", "--agent", ...agentIds, ...(global ? ["--global"] : []), "--yes", "--json"];
}

/** The environment without the npm_* variables npx sets, which leak into a nested npx and confuse it. */
export function cleanEnv(env: Env): Env {
  const out: Env = {};
  for (const [k, v] of Object.entries(env)) {
    if (k.startsWith("npm_") || k === "INIT_CWD" || k === "PROJECT_CWD") continue;
    out[k] = v;
  }
  return out;
}

/** The names the installer reports as installed, or null when its output is not the JSON list. */
export function parseInstalled(stdout: string): string[] | null {
  const start = stdout.indexOf("[");
  const end = stdout.lastIndexOf("]");
  if (start < 0 || end < start) return null;
  try {
    const list = JSON.parse(stdout.slice(start, end + 1)) as unknown;
    if (!Array.isArray(list)) return null;
    return list.filter((s): s is { name: string; status: string } => typeof s?.name === "string" && s.status === "installed").map((s) => s.name);
  } catch {
    return null;
  }
}
