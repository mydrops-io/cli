#!/usr/bin/env node
// mydrops: init | login | logout | whoami | library | search | ls | get | save | update |
//          trash | restore | projects | categories
// Exit codes: 0 ok, 1 error, 2 bad input, 3 a plan limit reached (402, after its message).
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { ApiError, apiBase, siteOf } from "./api.ts";
import { COMMANDS, UsageError, archiveGone, parseCli } from "./args.ts";
import type { CommandSpec } from "./args.ts";
import { startLoopback } from "./auth.ts";
import { CliError, runApiCommand } from "./commands.ts";
import { ENV_KEY } from "./config.ts";
import type { Deps } from "./deps.ts";
import { EXIT } from "./deps.ts";
import { runInit } from "./init.ts";
import { canOpenBrowser, findOnPath, openUrl, runCommand } from "./runner.ts";
import { apiFor, currentCredentials, login, logout, notSignedInLines } from "./signin.ts";
import { VERSION } from "./version.ts";

export type MainDeps = Deps;

function helpLines(): string[] {
  const width = Math.max(...COMMANDS.map((c) => c.name.length));
  return [
    `mydrops ${VERSION}: your MyDrops library from a terminal and from your coding agents`,
    "",
    "Usage: mydrops <command> [options]",
    "",
    "Commands:",
    ...COMMANDS.map((c) => `  ${c.name.padEnd(width)}  ${c.summary}`),
    "",
    "Every command takes --json (the API's JSON on stdout, nothing else) and --help.",
    "Start with: npx -y mydrops@latest init",
    "",
    "Environment: MYDROPS_API_KEY (an API key, mdk_your_key_here), MYDROPS_API_URL (another server).",
    "Exit codes: 0 ok, 1 error, 2 bad input, 3 a plan limit reached.",
    "Help: mydrops@ridio.io",
  ];
}

function commandHelpLines(c: CommandSpec): string[] {
  const width = Math.max(0, ...c.help.map(([f]) => f.length));
  return [
    `mydrops ${c.name}: ${c.summary}`,
    "",
    `Usage: ${c.usage}`,
    ...(c.help.length ? ["", "Options:", ...c.help.map(([f, t]) => `  ${f.padEnd(width)}  ${t}`)] : []),
    ...("json" in c.options ? ["", "--json prints the API's JSON on stdout and nothing else."] : []),
    "",
    "Examples:",
    ...c.examples.map((e) => `  ${e}`),
  ];
}

const fixText = (fix: unknown): string | null => {
  if (fix === null || fix === undefined || fix === "") return null;
  if (typeof fix === "string") return fix;
  if (Array.isArray(fix)) return fix.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(", ");
  return JSON.stringify(fix);
};

/** What an API error says to a person: its message, the fix, the upgrade path for a limit, the request id. */
export function errorLines(e: ApiError, site: string, o: { envKey?: boolean } = {}): string[] {
  if (e.status === 402 || e.code === "limit_reached") {
    const lines = [e.message];
    const up = e.limit?.upgrade;
    const link = `${site}${up?.path ?? "/app?settings=billing"}`;
    if (!e.message.includes(link)) lines.push(up?.plan ? `Upgrade to ${up.plan}: ${link}` : `Plans: ${link}`);
    return lines;
  }
  const lines = [`mydrops: ${e.message}`];
  const fix = fixText(e.fix);
  if (fix) lines.push(`Fix: ${fix}`);
  // MYDROPS_API_KEY always comes first, so signing in again would not help.
  if (e.status === 401 && o.envKey) lines.push(`The key in ${ENV_KEY} was refused. Make a new key in MyDrops > Settings > Agents, or unset ${ENV_KEY} to use your saved sign-in.`);
  else if (e.status === 401) lines.push("Run mydrops login to sign in again.");
  if (e.code === "account_suspended") lines.push("MyDrops suspended this account, so its keys and sign-ins stopped working. Contact mydrops@ridio.io if you think this is a mistake.");
  if (e.status === 403 && e.code === "insufficient_scope") lines.push("This key or sign-in can only read. Make a key with read and write in Settings, Agents, or run mydrops login.");
  if (e.retryAfter) lines.push(`Try again in ${e.retryAfter} seconds.`);
  if (e.requestId) lines.push(`Request id: ${e.requestId}`);
  return lines;
}

const exitFor = (e: ApiError) => (e.status === 402 || e.code === "limit_reached" ? EXIT.limit : e.status === 400 ? EXIT.usage : EXIT.error);

export async function main(argv: string[], deps: MainDeps): Promise<number> {
  let json = false;
  try {
    const p = parseCli(argv);
    json = "json" in p && p.json === true;
    // Archive was removed: its flags are taken and do nothing, said once each.
    for (const flag of ("ignored" in p ? p.ignored : undefined) ?? []) deps.err(archiveGone(flag));
    switch (p.cmd) {
      case "help":
        for (const l of p.topic ? commandHelpLines(p.topic) : helpLines()) deps.out(l);
        return EXIT.ok;
      case "version":
        deps.out(VERSION);
        return EXIT.ok;
      case "init": {
        const { cmd: _cmd, ...opts } = p;
        return await runInit(deps, opts);
      }
      case "login":
        return await login(deps, { key: p.key });
      case "logout":
        return await logout(deps);
      default: {
        const creds = currentCredentials(deps);
        if (!creds) {
          if (json && p.cmd === "whoami") deps.out(JSON.stringify({ signed_in: false }));
          for (const l of notSignedInLines(deps)) deps.err(l);
          return EXIT.error;
        }
        return await runApiCommand(p, apiFor(creds, deps), creds, deps);
      }
    }
  } catch (e) {
    if (e instanceof UsageError) {
      deps.err(e.message);
      return EXIT.usage;
    }
    if (e instanceof ApiError) {
      if (json) deps.out(JSON.stringify(e.body));
      let site = "https://mydrops.io";
      try {
        site = siteOf(apiBase(deps.env));
      } catch {
        // MYDROPS_API_URL was not a URL; the default site still has the plans.
      }
      for (const l of errorLines(e, site, { envKey: Boolean(deps.env[ENV_KEY]?.trim()) })) deps.err(l);
      return exitFor(e);
    }
    if (e instanceof CliError) {
      deps.err(`mydrops: ${e.message}`);
      return EXIT.error;
    }
    deps.err(`mydrops: ${(e as Error).message}`);
    return EXIT.error;
  }
}

/** One line from the terminal; a hidden answer (a pasted key) is not echoed. */
export function askLine(question: string, opts: { hidden?: boolean } = {}): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (opts.hidden) {
      const write = (rl as unknown as { _writeToOutput?: (s: string) => void })._writeToOutput;
      (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
        if (s.startsWith(question)) write?.call(rl, question);
        else if (s.includes("\n") || s.includes("\r")) write?.call(rl, "\n");
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

/** Everything piped on stdin; "" when stdin is a terminal or nothing arrives within 15 seconds. */
export function readStdin(timeoutMs = 15_000): Promise<string> {
  if (process.stdin.isTTY) return Promise.resolve("");
  return new Promise((resolve) => {
    let data = "";
    const done = () => {
      clearTimeout(timer);
      process.stdin.pause();
      resolve(data);
    };
    const timer = setTimeout(done, timeoutMs);
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c: string) => (data += c));
    process.stdin.on("end", done);
    process.stdin.on("error", done);
  });
}

function isEntry(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) {
  const env = process.env;
  const code = await main(process.argv.slice(2), {
    env,
    home: homedir(),
    cwd: process.cwd(),
    fetch,
    out: (l) => console.log(l),
    err: (l) => console.error(l),
    interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    ask: askLine,
    readStdin: () => readStdin(),
    run: runCommand,
    onPath: (cmd) => findOnPath(cmd, env, process.platform) !== null,
    browser: canOpenBrowser(process.platform, env),
    openUrl,
    loopback: startLoopback,
  });
  process.exitCode = code;
}
