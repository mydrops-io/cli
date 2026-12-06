// What the commands need from the outside world. cli.ts passes the real ones; tests pass fakes
// (a fake fetch, a temporary home, a fake runner), so no test reaches the network or starts a process.
import type { Loopback } from "./auth.ts";
import type { Env, Runner } from "./runner.ts";

export interface Deps {
  env: Env;
  home: string;
  cwd: string;
  fetch: typeof fetch;
  out: (line: string) => void;
  err: (line: string) => void;
  /** False when there is no terminal to ask in (a script, an agent's shell). */
  interactive: boolean;
  /** Ask one question; `hidden` keeps a pasted key off the screen. */
  ask: (question: string, opts?: { hidden?: boolean }) => Promise<string>;
  /** Everything piped on stdin, or "" when nothing comes. */
  readStdin: () => Promise<string>;
  /** Starts the skills installer and the agents' CLIs. */
  run: Runner;
  /** Whether a program is on PATH. */
  onPath: (cmd: string) => boolean;
  /** Whether a browser can open here, on the machine the loopback address belongs to. */
  browser: boolean;
  openUrl: (url: string) => void;
  loopback: () => Promise<Loopback>;
  /** A new Idempotency-Key; tests fix it. */
  newKey?: () => string;
  /** How long the browser sign-in waits (default 5 minutes). */
  signInTimeoutMs?: number;
}

export const EXIT = { ok: 0, error: 1, usage: 2, limit: 3 } as const;
