// Signing in with the browser: OAuth 2.1 with a loopback redirect, as other command-line clients
// do. The CLI reads the endpoints from the discovery document, registers itself as a native
// public client (no secret), opens the consent page, and catches the code on 127.0.0.1 at a
// random port. PKCE (S256) and a random state protect the exchange. Access tokens last an hour;
// tokenFetch trades the refresh token for a new pair once on a 401 and retries the request.
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export const SCOPES = "mydrops:read mydrops:write offline_access";
export const CLIENT_NAME = "MyDrops CLI";
export const CLIENT_URI = "https://github.com/mydrops-io/cli";

export interface Discovery {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string | null;
  revocationEndpoint: string | null;
}

export interface TokenSet {
  accessToken: string;
  refreshToken: string | null;
}

/** A sign-in that can no longer be refreshed; the person signs in again. */
export class SignInEnded extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignInEnded";
  }
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json().catch(() => null)) as unknown;
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** The authorization server's endpoints (RFC 8414). */
export async function discover(site: string, doFetch: typeof fetch): Promise<Discovery> {
  let res: Response;
  try {
    res = await doFetch(`${site}/.well-known/oauth-authorization-server`, { headers: { Accept: "application/json" } });
  } catch (e) {
    throw new Error(`Could not reach MyDrops at ${site} (${(e as Error).message}).`);
  }
  const body = await readJson(res);
  const authorizationEndpoint = str(body.authorization_endpoint);
  const tokenEndpoint = str(body.token_endpoint);
  if (!res.ok || !authorizationEndpoint || !tokenEndpoint) throw new Error(`MyDrops' sign-in is not available at ${site} (${res.status}).`);
  return { authorizationEndpoint, tokenEndpoint, registrationEndpoint: str(body.registration_endpoint), revocationEndpoint: str(body.revocation_endpoint) };
}

/** Register this CLI as a native public client (RFC 7591); answers the client id. */
export async function registerClient(endpoint: string, redirectUri: string, version: string, doFetch: typeof fetch): Promise<string> {
  const res = await doFetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_name: CLIENT_NAME,
      client_uri: CLIENT_URI,
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: SCOPES,
      software_id: "mydrops-cli",
      software_version: version,
    }),
  });
  const body = await readJson(res);
  const id = str(body.client_id);
  if (!res.ok || !id) throw new Error(`MyDrops did not register the CLI for sign-in (${str(body.error) ?? res.status}).`);
  return id;
}

/** A PKCE pair: the verifier stays here, the S256 challenge goes to the consent page. */
export function pkce(random: (n: number) => Buffer = randomBytes): { verifier: string; challenge: string } {
  const verifier = random(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export const newState = (random: (n: number) => Buffer = randomBytes) => random(16).toString("base64url");

export function authorizeUrl(endpoint: string, o: { clientId: string; redirectUri: string; state: string; challenge: string; resource: string }): string {
  const params: [string, string][] = [
    ["response_type", "code"],
    ["client_id", o.clientId],
    ["redirect_uri", o.redirectUri],
    ["scope", SCOPES],
    ["state", o.state],
    ["code_challenge", o.challenge],
    ["code_challenge_method", "S256"],
    ["resource", o.resource],
  ];
  const q = params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return `${endpoint}${endpoint.includes("?") ? "&" : "?"}${q}`;
}

async function tokenRequest(endpoint: string, form: Record<string, string>, doFetch: typeof fetch): Promise<{ ok: boolean; body: Record<string, unknown>; status: number }> {
  const res = await doFetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(form).toString(),
  });
  return { ok: res.ok, body: await readJson(res), status: res.status };
}

const why = (body: Record<string, unknown>, status: number) => {
  const e = str(body.error);
  const d = str(body.error_description);
  return e ? (d ? `${e}: ${d}` : e) : String(status);
};

/** Trade the code from the consent page for tokens. */
export async function exchangeCode(
  tokenEndpoint: string,
  o: { code: string; verifier: string; clientId: string; redirectUri: string; resource: string },
  doFetch: typeof fetch,
): Promise<TokenSet> {
  const r = await tokenRequest(
    tokenEndpoint,
    { grant_type: "authorization_code", code: o.code, redirect_uri: o.redirectUri, client_id: o.clientId, code_verifier: o.verifier, resource: o.resource },
    doFetch,
  );
  const access = str(r.body.access_token);
  if (!r.ok || !access) throw new Error(`The sign-in could not finish (${why(r.body, r.status)}). Run mydrops login to try again.`);
  return { accessToken: access, refreshToken: str(r.body.refresh_token) };
}

/** A new access token for the refresh token; refresh tokens rotate, so the answer has a new one too. */
export async function refreshAccessToken(o: { tokenEndpoint: string; refreshToken: string; clientId: string | null; resource: string; fetch: typeof fetch }): Promise<TokenSet> {
  const form: Record<string, string> = { grant_type: "refresh_token", refresh_token: o.refreshToken, resource: o.resource };
  if (o.clientId) form.client_id = o.clientId;
  const r = await tokenRequest(o.tokenEndpoint, form, o.fetch);
  const access = str(r.body.access_token);
  if (!r.ok || !access) throw new SignInEnded(`Your MyDrops sign-in has ended (${why(r.body, r.status)}). Run mydrops login to sign in again.`);
  return { accessToken: access, refreshToken: str(r.body.refresh_token) ?? o.refreshToken };
}

/** Revoke a token (RFC 7009). Best effort: signing out locally does not wait on it. */
export async function revokeToken(endpoint: string, token: string, clientId: string | null, doFetch: typeof fetch): Promise<boolean> {
  try {
    const form: Record<string, string> = { token, token_type_hint: "refresh_token" };
    if (clientId) form.client_id = clientId;
    const r = await tokenRequest(endpoint, form, doFetch);
    return r.ok;
  } catch {
    return false;
  }
}

export interface TokenCreds {
  accessToken: string;
  refreshToken: string | null;
  clientId: string | null;
  tokenEndpoint: string | null;
}

/**
 * A fetch that sends the current access token and, on a 401, refreshes once, reports the new
 * pair through onRefresh (which saves it) and sends the request again.
 */
export function tokenFetch(creds: TokenCreds, o: { fetch: typeof fetch; site: string; resource: string; onRefresh: (t: TokenSet & { tokenEndpoint: string }) => void }): typeof fetch {
  let access = creds.accessToken;
  let refresh = creds.refreshToken;
  let endpoint = creds.tokenEndpoint;
  const send = (input: Parameters<typeof fetch>[0], init: RequestInit | undefined) =>
    o.fetch(input, { ...init, headers: { ...((init?.headers ?? {}) as Record<string, string>), Authorization: `Bearer ${access}` } });
  return async (input, init) => {
    const res = await send(input, init);
    if (res.status !== 401 || !refresh) return res;
    endpoint ??= (await discover(o.site, o.fetch)).tokenEndpoint;
    const t = await refreshAccessToken({ tokenEndpoint: endpoint, refreshToken: refresh, clientId: creds.clientId, resource: o.resource, fetch: o.fetch });
    access = t.accessToken;
    refresh = t.refreshToken;
    o.onRefresh({ ...t, tokenEndpoint: endpoint });
    return send(input, init);
  };
}

/** The local address the consent page sends the person back to. */
export interface Loopback {
  redirectUri: string;
  /** The code from the first callback that carries this state; rejects on a refusal or after `timeoutMs`. */
  waitForCode(state: string, timeoutMs: number): Promise<string>;
  close(): void;
}

const PAGE = (title: string, line: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head>` +
  `<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.5">` +
  `<h1 style="font-size:1.25rem">${title}</h1><p>${line}</p></body></html>`;

/** Listen on 127.0.0.1 at a port the system picks, for GET /callback. */
export function startLoopback(): Promise<Loopback> {
  return new Promise((resolve, reject) => {
    let expected: string | null = null;
    let settle: ((r: { code: string } | { error: string }) => void) | null = null;
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname !== "/callback") {
        res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
        return;
      }
      const state = url.searchParams.get("state");
      const code = url.searchParams.get("code");
      const error = url.searchParams.get("error");
      const html = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" };
      if (!expected || state !== expected) {
        res.writeHead(400, html).end(PAGE("This sign-in was not started here", "Go back to the terminal and run mydrops login again."));
        return;
      }
      if (error || !code) {
        res.writeHead(200, html).end(PAGE("MyDrops was not connected", "You can close this tab and go back to the terminal."));
        settle?.({ error: error ?? "no code" });
        return;
      }
      res.writeHead(200, html).end(PAGE("Signed in to MyDrops", "You can close this tab and go back to the terminal."));
      settle?.({ code });
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        redirectUri: `http://127.0.0.1:${port}/callback`,
        waitForCode(state, timeoutMs) {
          expected = state;
          return new Promise<string>((ok, fail) => {
            const timer = setTimeout(() => {
              settle = null;
              fail(new Error(`No answer from the browser after ${Math.round(timeoutMs / 60_000)} minutes. Run mydrops login to try again.`));
            }, timeoutMs);
            settle = (r) => {
              clearTimeout(timer);
              settle = null;
              if ("code" in r) ok(r.code);
              else fail(new Error(`MyDrops was not connected (${r.error}).`));
            };
          });
        },
        close() {
          server.close();
          server.closeAllConnections?.();
        },
      });
    });
  });
}

export interface BrowserSignIn {
  site: string;
  resource: string;
  version: string;
  fetch: typeof fetch;
  open: (url: string) => void;
  out: (line: string) => void;
  loopback: () => Promise<Loopback>;
  /** A client this CLI registered before on the same site; loopback redirects match on any port. */
  clientId: string | null;
  timeoutMs: number;
}

export interface SignedIn extends TokenSet {
  clientId: string;
  tokenEndpoint: string;
  revocationEndpoint: string | null;
}

/** The whole browser sign-in: discovery, registration, consent, the code, the tokens. */
export async function signInWithBrowser(o: BrowserSignIn): Promise<SignedIn> {
  const d = await discover(o.site, o.fetch);
  const lb = await o.loopback();
  try {
    let clientId = o.clientId;
    if (!clientId) {
      if (!d.registrationEndpoint) throw new Error("MyDrops does not offer client registration, so the CLI cannot sign in with the browser. Use mydrops login --key.");
      clientId = await registerClient(d.registrationEndpoint, lb.redirectUri, o.version, o.fetch);
    }
    const { verifier, challenge } = pkce();
    const state = newState();
    const url = authorizeUrl(d.authorizationEndpoint, { clientId, redirectUri: lb.redirectUri, state, challenge, resource: o.resource });
    o.out("Opening your browser to sign in to MyDrops. If it does not open, go to:");
    o.out(url);
    o.open(url);
    const code = await lb.waitForCode(state, o.timeoutMs);
    const tokens = await exchangeCode(d.tokenEndpoint, { code, verifier, clientId, redirectUri: lb.redirectUri, resource: o.resource }, o.fetch);
    return { ...tokens, clientId, tokenEndpoint: d.tokenEndpoint, revocationEndpoint: d.revocationEndpoint };
  } finally {
    lb.close();
  }
}
