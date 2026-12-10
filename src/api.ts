// The REST client every command shares: https://mydrops.io/api/v1 (or MYDROPS_API_URL), JSON in
// and out. It names itself (User-Agent and X-MyDrops-Client: cli), sends an Idempotency-Key on
// every write so a repeated request cannot write twice, refreshes a browser sign-in once on a
// 401, and turns every error answer into an ApiError with the API's own code and message.
// No runtime dependencies: Node 20+ fetch only.
import { randomUUID } from "node:crypto";

import { SignInEnded, tokenFetch } from "./auth.ts";
import type { TokenSet } from "./auth.ts";
import type { Credentials } from "./config.ts";
import type { Env } from "./runner.ts";

export const DEFAULT_API = "https://mydrops.io/api/v1";

/** The API base: MYDROPS_API_URL for a local or staging server, without a trailing slash. */
export function apiBase(env: Env): string {
  const raw = env.MYDROPS_API_URL?.trim() || DEFAULT_API;
  try {
    new URL(raw);
  } catch {
    throw new Error(`MYDROPS_API_URL is not a URL: ${raw}`);
  }
  return raw.replace(/\/+$/, "");
}

/** The site the API belongs to: its sign-in, its app links and its MCP server live there. */
export const siteOf = (base: string) => new URL(base).origin;
export const mcpUrl = (base: string) => `${siteOf(base)}/mcp`;

export function clientHeaders(version: string): Record<string, string> {
  return {
    "User-Agent": `mydrops-cli/${version} (+https://github.com/mydrops-io/cli)`,
    "X-MyDrops-Client": "cli",
  };
}

/** A plan limit, as a 402 `limit_reached` carries it. */
export interface Limit {
  code?: string;
  meter?: string;
  limit?: number;
  usage?: number;
  adding?: number;
  plan?: string;
  upgrade?: { plan?: string; path?: string };
}

export interface ErrorFields {
  code: string;
  message: string;
  retryable?: boolean;
  request_id?: string;
  fix?: unknown;
  limit?: Limit;
}

export class ApiError extends Error {
  status: number;
  code: string;
  retryable: boolean;
  requestId: string | null;
  fix: unknown;
  limit: Limit | null;
  retryAfter: string | null;
  /** The answer as the API sent it, printed as it is for --json. */
  body: unknown;
  constructor(status: number, fields: ErrorFields, o: { body?: unknown; retryAfter?: string | null } = {}) {
    super(fields.message);
    this.name = "ApiError";
    this.status = status;
    this.code = fields.code;
    this.retryable = fields.retryable === true;
    this.requestId = fields.request_id ?? null;
    this.fix = fields.fix ?? null;
    this.limit = fields.limit ?? null;
    this.retryAfter = o.retryAfter ?? null;
    this.body = o.body ?? { error: fields };
  }
}

/** An ApiError from an error answer, whatever its shape. */
export function errorFrom(status: number, body: unknown, headers: { get(name: string): string | null }): ApiError {
  const e = (body as { error?: Partial<ErrorFields> } | null)?.error;
  const fields: ErrorFields = {
    code: typeof e?.code === "string" ? e.code : `http_${status}`,
    message: typeof e?.message === "string" && e.message ? e.message : `MyDrops answered ${status}.`,
    ...(typeof e?.retryable === "boolean" ? { retryable: e.retryable } : { retryable: status === 429 || status >= 500 }),
    ...(typeof e?.request_id === "string" ? { request_id: e.request_id } : headers.get("x-request-id") ? { request_id: headers.get("x-request-id")! } : {}),
    ...(e?.fix !== undefined ? { fix: e.fix } : {}),
    ...(e?.limit && typeof e.limit === "object" ? { limit: e.limit } : {}),
  };
  return new ApiError(status, fields, { body: e ? body : { error: fields }, retryAfter: headers.get("retry-after") });
}

export type Query = Record<string, string | number | boolean | undefined>;

function query(params: Query = {}): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}

export interface ApiOptions {
  base: string;
  credentials: Credentials;
  version: string;
  fetch: typeof fetch;
  /** Saves a refreshed browser sign-in. */
  onRefresh?: (t: TokenSet & { tokenEndpoint: string }) => void;
  /** A new Idempotency-Key (8 to 255 characters). */
  newKey?: () => string;
}

export type Api = ReturnType<typeof createApi>;

export function createApi(o: ApiOptions) {
  const creds = o.credentials;
  const doFetch: typeof fetch =
    creds.kind === "token" ? tokenFetch(creds, { fetch: o.fetch, site: siteOf(o.base), resource: o.base, onRefresh: o.onRefresh ?? (() => {}) }) : o.fetch;
  const newKey = o.newKey ?? (() => `cli-${randomUUID()}`);

  async function request<T = unknown>(method: string, path: string, opts: { query?: Query; body?: unknown; idempotencyKey?: string } = {}): Promise<T> {
    const headers: Record<string, string> = { ...clientHeaders(o.version), Accept: "application/json" };
    if (creds.kind === "key") headers.Authorization = `Bearer ${creds.apiKey}`;
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (method !== "GET") headers["Idempotency-Key"] = opts.idempotencyKey ?? newKey();
    const url = `${o.base}/${path.replace(/^\//, "")}${query(opts.query)}`;
    let res: Response;
    try {
      res = await doFetch(url, { method, headers, ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}) });
    } catch (e) {
      if (e instanceof SignInEnded) throw new ApiError(401, { code: "unauthorized", message: e.message, fix: "Run mydrops login to sign in again." });
      if (e instanceof ApiError) throw e;
      const cause = (e as { cause?: { message?: string } }).cause?.message;
      throw new ApiError(0, {
        code: "network",
        message: `Could not reach MyDrops at ${o.base} (${cause ?? (e as Error).message}).`,
        retryable: true,
        fix: "Check your connection, and MYDROPS_API_URL if you set it, then run the same command again.",
      });
    }
    if (res.status === 204) return null as T;
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (!res.ok) throw errorFrom(res.status, body, res.headers);
    return body as T;
  }

  return {
    base: o.base,
    site: siteOf(o.base),
    request,
    get: <T = unknown>(path: string, q?: Query) => request<T>("GET", path, { query: q }),
    post: <T = unknown>(path: string, body: unknown = {}, idempotencyKey?: string) => request<T>("POST", path, { body, ...(idempotencyKey ? { idempotencyKey } : {}) }),
    patch: <T = unknown>(path: string, body: unknown) => request<T>("PATCH", path, { body }),
    del: <T = unknown>(path: string, body?: unknown) => request<T>("DELETE", path, body === undefined ? {} : { body }),
  };
}

/** A path segment from an id, slug or tag the person typed. */
export const seg = (s: string) => encodeURIComponent(s);
