// Credentials: a check with the free GET /me, a key from a hidden prompt or stdin, the browser
// sign-in, and signing out. Nothing is saved until GET /me accepts it, and it is always saved to
// ~/.mydrops/config.json, never into a project. A key is never read from the command line.
import { ApiError, apiBase, createApi, siteOf } from "./api.ts";
import { revokeToken, signInWithBrowser } from "./auth.ts";
import type { SignedIn } from "./auth.ts";
import { CONFIG_LABEL, ENV_KEY, NO_CREDENTIALS, credentialsFrom, maskKey, readConfig, saveConfig } from "./config.ts";
import type { Credentials } from "./config.ts";
import type { Deps } from "./deps.ts";
import { EXIT } from "./deps.ts";
import { whoLine } from "./format.ts";
import type { Me } from "./format.ts";
import { VERSION } from "./version.ts";

export const SIGN_IN_TIMEOUT_MS = 5 * 60_000;

export const keysPage = (deps: Pick<Deps, "env">) => `${siteOf(apiBase(deps.env))}/app?settings=agents`;

/**
 * The API client for these credentials. A refreshed browser sign-in is saved as it happens, but
 * only for credentials that are saved already: new ones are saved after GET /me accepts them.
 */
export function apiFor(creds: Credentials, deps: Deps, o: { persist?: boolean } = {}) {
  return createApi({
    base: apiBase(deps.env),
    credentials: creds,
    version: VERSION,
    fetch: deps.fetch,
    ...(deps.newKey ? { newKey: deps.newKey } : {}),
    onRefresh: (t) => {
      if (o.persist !== false) saveConfig(deps.home, { accessToken: t.accessToken, refreshToken: t.refreshToken ?? undefined, tokenEndpoint: t.tokenEndpoint });
    },
  });
}

/** The person and workspace, or null when MyDrops refused these credentials. */
export async function meWith(creds: Credentials, deps: Deps, o: { persist?: boolean } = {}): Promise<Me | null> {
  try {
    return await apiFor(creds, deps, o).get<Me>("/me");
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return null;
    throw e;
  }
}

export function notSignedInLines(deps: Pick<Deps, "env">): string[] {
  return [
    "You are not signed in to MyDrops.",
    "Run: npx -y mydrops@latest login (it opens your browser), or mydrops login --key to paste an API key.",
    `Or set ${ENV_KEY} to a key from MyDrops, Settings, AI apps (${keysPage(deps)}).`,
  ];
}

/** The three ways in, for a shell with no terminal to ask in and no browser to open. */
export function noWayLines(deps: Pick<Deps, "env">): string[] {
  return [
    "There is no terminal or browser here to sign in with. Set up MyDrops one of three ways:",
    `  1. Set ${ENV_KEY}=mdk_your_key_here, with a key from MyDrops, Settings, AI apps (${keysPage(deps)}).`,
    "  2. Pipe a key in: npx -y mydrops@latest login --key < key.txt",
    "  3. Run npx -y mydrops@latest init in your own terminal on this computer, where it can open a browser.",
  ];
}

/** A key from a hidden prompt, or from stdin when there is no terminal. */
export async function keySignIn(deps: Deps): Promise<boolean> {
  let key: string;
  if (deps.interactive) {
    deps.out(`Make a key in MyDrops, Settings, AI apps: ${keysPage(deps)}`);
    key = (await deps.ask("Paste your MyDrops API key: ", { hidden: true })).trim();
    if (!key) {
      deps.err("No key given, so nothing was saved.");
      return false;
    }
  } else {
    key = (await deps.readStdin()).split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "";
    if (!key) {
      for (const l of noWayLines(deps)) deps.err(l);
      return false;
    }
  }
  if (!/^mdk_\S+$/.test(key)) {
    deps.err("That is not a MyDrops API key: keys start with mdk_.");
    return false;
  }
  const me = await meWith({ kind: "key", apiKey: key, source: "pasted" }, deps, { persist: false });
  if (!me) {
    deps.err(`MyDrops refused that key. Check it in Settings, AI apps (${keysPage(deps)}) and try again.`);
    return false;
  }
  saveConfig(deps.home, { ...NO_CREDENTIALS, apiKey: key });
  deps.out(`Key ${maskKey(key)} saved to ${CONFIG_LABEL}.`);
  deps.out(whoLine(me));
  return true;
}

/** OAuth in the browser, then GET /me with the new token, then save. */
export async function browserSignIn(deps: Deps): Promise<boolean> {
  const base = apiBase(deps.env);
  const site = siteOf(base);
  const config = readConfig(deps.home);
  const saved = config.site === site ? (config.clientId ?? null) : null;
  let r: SignedIn;
  try {
    r = await signInWithBrowser({
      site,
      resource: base,
      version: VERSION,
      fetch: deps.fetch,
      open: deps.openUrl,
      out: deps.out,
      loopback: deps.loopback,
      clientId: saved,
      timeoutMs: deps.signInTimeoutMs ?? SIGN_IN_TIMEOUT_MS,
    });
  } catch (e) {
    // A client MyDrops no longer knows would fail the same way every time: register afresh next time.
    if (saved) saveConfig(deps.home, { clientId: undefined });
    throw e;
  }
  const creds: Credentials = { kind: "token", accessToken: r.accessToken, refreshToken: r.refreshToken, clientId: r.clientId, tokenEndpoint: r.tokenEndpoint, source: CONFIG_LABEL };
  const me = await meWith(creds, deps, { persist: false });
  if (!me) {
    deps.err("MyDrops did not accept the new sign-in. Run mydrops login to try again.");
    return false;
  }
  saveConfig(deps.home, {
    ...NO_CREDENTIALS,
    accessToken: r.accessToken,
    refreshToken: r.refreshToken ?? undefined,
    clientId: r.clientId,
    site,
    tokenEndpoint: r.tokenEndpoint,
    revocationEndpoint: r.revocationEndpoint ?? undefined,
  });
  deps.out(`Signed in. Saved to ${CONFIG_LABEL}.`);
  deps.out(whoLine(me));
  return true;
}

/** New credentials: a key when asked for, else the browser, else a key from a terminal, else the three ways. */
export async function signIn(deps: Deps, o: { key: boolean }): Promise<boolean> {
  if (o.key) return keySignIn(deps);
  if (deps.browser) return browserSignIn(deps);
  if (deps.interactive) {
    deps.out("No browser can open here, so sign in with an API key instead.");
    return keySignIn(deps);
  }
  for (const l of noWayLines(deps)) deps.err(l);
  return false;
}

export async function login(deps: Deps, o: { key: boolean }): Promise<number> {
  if (deps.env[ENV_KEY]?.trim()) deps.out(`Note: ${ENV_KEY} is set in this shell, and it comes before the saved sign-in.`);
  return (await signIn(deps, o)) ? EXIT.ok : EXIT.error;
}

export async function logout(deps: Deps): Promise<number> {
  const c = readConfig(deps.home);
  const token = c.refreshToken ?? c.accessToken;
  if (token && c.revocationEndpoint) await revokeToken(c.revocationEndpoint, token, c.clientId ?? null, deps.fetch);
  if (c.apiKey || c.accessToken || c.refreshToken) {
    saveConfig(deps.home, NO_CREDENTIALS);
    deps.out(`Signed out. Removed the saved credentials from ${CONFIG_LABEL}.`);
  } else {
    deps.out("There was no saved sign-in to remove.");
  }
  if (deps.env[ENV_KEY]?.trim()) deps.out(`${ENV_KEY} is still set, so commands in this shell keep using that key.`);
  return EXIT.ok;
}

/** The credentials in use, or null with the way to sign in printed. */
export function currentCredentials(deps: Deps): Credentials | null {
  return credentialsFrom(deps.env, readConfig(deps.home));
}

export function credentialsLine(creds: Credentials): string {
  return creds.kind === "key" ? `With the key ${maskKey(creds.apiKey)} from ${creds.source}.` : `With your browser sign-in, saved in ${creds.source}.`;
}
