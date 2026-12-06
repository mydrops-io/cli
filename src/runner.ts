// Every program this CLI starts (npx for the skills, the agents' own CLIs for the MCP server)
// goes through a Runner, so tests pass a fake one and never start a real process.
import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import path from "node:path";

export type Env = Record<string, string | undefined>;

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type Runner = (command: string, args: string[], o?: { env?: Env; cwd?: string; timeoutMs?: number }) => Promise<RunResult>;

const PLAIN = /^[A-Za-z0-9_\-./:=@,+]+$/;

/**
 * How to start a program. Windows starts npx and npm-installed CLIs through .cmd files, which Node
 * runs only with a shell, and Node warns when arguments go to a shell separately, so they go as
 * one line, each argument quoted unless it is plain. The arguments are fixed strings.
 */
export function spawnPlan(command: string, args: string[], platform: string): { command: string; args: string[]; shell: boolean } {
  if (platform !== "win32") return { command, args, shell: false };
  const quote = (a: string) => (PLAIN.test(a) ? a : `"${a.replace(/"/g, '""')}"`);
  return { command: [command, ...args].map(quote).join(" "), args: [], shell: true };
}

/** Runs a program with no terminal input, so a prompt can only fail, never wait. */
export const runCommand: Runner = (command, args, o = {}) =>
  new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let child;
    try {
      const plan = spawnPlan(command, args, process.platform);
      child = spawn(plan.command, plan.args, {
        cwd: o.cwd,
        env: (o.env ?? process.env) as NodeJS.ProcessEnv,
        stdio: ["ignore", "pipe", "pipe"],
        shell: plan.shell,
        timeout: o.timeoutMs ?? 120_000,
        windowsHide: true,
      });
    } catch (e) {
      resolve({ code: -1, stdout: "", stderr: (e as Error).message });
      return;
    }
    child.stdout?.on("data", (b: Buffer) => (stdout += b.toString("utf8")));
    child.stderr?.on("data", (b: Buffer) => (stderr += b.toString("utf8")));
    child.on("error", (e) => resolve({ code: -1, stdout, stderr: stderr || e.message }));
    child.on("close", (code) => resolve({ code: code ?? -1, stdout, stderr }));
  });

/** Whether `cmd` is a program on PATH, found without starting anything. */
export function findOnPath(cmd: string, env: Env, platform: string, exists: (p: string) => boolean = isFile): string | null {
  const dirs = (env.PATH ?? env.Path ?? "").split(platform === "win32" ? ";" : ":").filter(Boolean);
  const exts = platform === "win32" ? (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean) : [""];
  const join = platform === "win32" ? path.win32.join : path.posix.join;
  for (const d of dirs) {
    for (const ext of exts) {
      const p = join(d.replace(/^"|"$/g, ""), cmd + ext);
      if (exists(p)) return p;
    }
  }
  return null;
}

function isFile(p: string): boolean {
  try {
    return existsSync(p) && statSync(p).isFile();
  } catch {
    return false;
  }
}

/** Whether a browser can open on this machine, where the sign-in's loopback address is reachable. */
export function canOpenBrowser(platform: string, env: Env): boolean {
  if (env.CI) return false;
  if (platform === "win32" || platform === "darwin") return !(env.SSH_CONNECTION || env.SSH_TTY);
  return Boolean(env.DISPLAY || env.WAYLAND_DISPLAY);
}

/**
 * The program that opens a link in the default browser. On Windows, `start` would read the `&`
 * in a link as a new command, so the link goes to the URL handler directly.
 */
export function openerFor(url: string, platform: string): { command: string; args: string[] } {
  if (platform === "win32") return { command: "rundll32", args: ["url.dll,FileProtocolHandler", url] };
  if (platform === "darwin") return { command: "open", args: [url] };
  return { command: "xdg-open", args: [url] };
}

/** Open a link in the default browser, without waiting for it. */
export function openUrl(url: string): void {
  const o = openerFor(url, process.platform);
  try {
    const child = spawn(o.command, o.args, { detached: true, stdio: "ignore", windowsHide: true });
    child.on("error", () => {});
    child.unref();
  } catch {
    // The link is printed too, so the person can open it by hand.
  }
}
