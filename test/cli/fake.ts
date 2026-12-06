// Fakes for every outside thing: the API, the runner, the browser, the terminal. No test
// reaches the network or starts a process.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Loopback } from "../../src/auth.ts";
import type { Deps } from "../../src/deps.ts";
import type { RunResult } from "../../src/runner.ts";

export const temp = (p: string) => mkdtempSync(path.join(tmpdir(), p));

export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  status === 204 ? new Response(null, { status }) : new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

export const GOOD_KEY = "mdk_test_notarealkey1234";
export const API = "https://mydrops.io/api/v1";

export const ME = {
  person: { id: "u1", name: "Ada", email: "ada@localhost" },
  workspace: { id: "w1", name: "Ada's library", personal: true, role: "owner" },
  scopes: ["mydrops:read", "mydrops:write"],
  plan: { plan: "free", limits: {}, usage: {} },
};

export const CARD = {
  id: "d1",
  kind: "link",
  title: "Linear's new sidebar",
  url: "https://example.test/post",
  app_url: "https://mydrops.io/app?drop=d1",
  categories: ["design"],
  tags: ["sidebar"],
  projects: [{ id: "p1", name: "Redesign" }],
  status: "ready",
};

export interface Seen {
  method: string;
  url: string;
  path: string;
  headers: Record<string, string>;
  body: string | null;
  /** The bytes of a binary body (an upload or one of its parts). */
  bytes?: Buffer;
}

export type Route = (s: Seen) => Response | Promise<Response> | undefined;

/**
 * A fetch that records every request and answers from `routes` (first match wins), then the
 * defaults: discovery, registration, token, GET /me for the good key or token "at1".
 */
export function fakeFetch(routes: Route[] = []) {
  const seen: Seen[] = [];
  const f: typeof fetch = async (input, init) => {
    const url = String(input);
    const u = new URL(url);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
    const body = init?.body === undefined || init?.body === null ? null : typeof init.body === "string" ? init.body : "<bytes>";
    const s: Seen = { method: init?.method ?? "GET", url, path: u.pathname.replace(/^\/api\/v1/, ""), headers, body };
    if (init?.body instanceof Uint8Array) s.bytes = Buffer.from(init.body);
    seen.push(s);
    for (const r of routes) {
      const res = await r(s);
      if (res) return res;
    }
    if (u.pathname === "/.well-known/oauth-authorization-server") {
      return json(200, {
        issuer: u.origin,
        authorization_endpoint: `${u.origin}/api/auth/oauth2/authorize`,
        token_endpoint: `${u.origin}/api/auth/oauth2/token`,
        registration_endpoint: `${u.origin}/api/auth/oauth2/register`,
        revocation_endpoint: `${u.origin}/api/auth/oauth2/revoke`,
      });
    }
    if (u.pathname === "/api/auth/oauth2/register") return json(201, { client_id: "cid-new" });
    if (u.pathname === "/api/auth/oauth2/token") return json(200, { access_token: "at1", refresh_token: "rt1", token_type: "Bearer", expires_in: 3600 });
    if (u.pathname === "/api/auth/oauth2/revoke") return json(200, {});
    if (s.path === "/me") {
      const auth = headers.Authorization;
      return auth === `Bearer ${GOOD_KEY}` || auth === "Bearer at1" ? json(200, ME) : json(401, { error: { code: "unauthorized", message: "Invalid API key", retryable: false, request_id: "req_401" } });
    }
    return json(404, { error: { code: "not_found", message: `No route ${s.method} ${s.path}`, retryable: false } });
  };
  return { f, seen };
}

/** A runner that records each command and answers from `answer`. */
export function fakeRunner(answer: (cmd: string, args: string[]) => Partial<RunResult> = () => ({})) {
  const calls: { cmd: string; args: string[]; env?: Record<string, string | undefined>; cwd?: string }[] = [];
  const run: Deps["run"] = async (cmd, args, o = {}) => {
    calls.push({ cmd, args, env: o.env, cwd: o.cwd });
    return { code: 0, stdout: "", stderr: "", ...answer(cmd, args) };
  };
  return { run, calls };
}

/** A loopback that hands back `code` for whatever state it is asked for. */
export function fakeLoopback(code = "code123", o: { fail?: string } = {}) {
  const state = { asked: null as string | null, closed: false };
  const loopback = async (): Promise<Loopback> => ({
    redirectUri: "http://127.0.0.1:49152/callback",
    async waitForCode(s) {
      state.asked = s;
      if (o.fail) throw new Error(o.fail);
      return code;
    },
    close() {
      state.closed = true;
    },
  });
  return { loopback, state };
}

export function fakeDeps(over: Partial<Deps> & { routes?: Route[]; answers?: string[]; stdin?: string } = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const asked: { q: string; hidden: boolean }[] = [];
  const opened: string[] = [];
  const answers = [...(over.answers ?? [])];
  const net = fakeFetch(over.routes);
  const runner = fakeRunner();
  const lb = fakeLoopback();
  let keyN = 0;
  const d: Deps = {
    env: {},
    home: temp("md-home-"),
    cwd: temp("md-cwd-"),
    fetch: net.f,
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    interactive: true,
    ask: async (q, o) => {
      asked.push({ q, hidden: o?.hidden === true });
      return answers.shift() ?? "";
    },
    readStdin: async () => over.stdin ?? "",
    run: runner.run,
    onPath: () => false,
    browser: true,
    openUrl: (u) => opened.push(u),
    loopback: lb.loopback,
    newKey: () => `test-key-${++keyN}`,
    ...over,
  };
  return { d, out, err, asked, opened, seen: net.seen, calls: runner.calls, loopbackState: lb.state };
}
