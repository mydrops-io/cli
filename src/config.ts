// ~/.mydrops/config.json: the saved key or browser sign-in, outside every project folder so it
// is never committed. Written owner-only (mode 600) where the OS allows it.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface Config {
  apiKey?: string;
  accessToken?: string;
  refreshToken?: string;
  /** The OAuth client this CLI registered, reused for the next sign-in on the same site. */
  clientId?: string;
  /** The site the client and tokens belong to, for example https://mydrops.io. */
  site?: string;
  tokenEndpoint?: string;
  revocationEndpoint?: string;
  /** The agents init installed the skills for. */
  installed?: string[];
  /** The agents init added the MCP server to. */
  mcp?: string[];
  savedAt?: string;
}

export type Credentials =
  | { kind: "key"; apiKey: string; source: string }
  | { kind: "token"; accessToken: string; refreshToken: string | null; clientId: string | null; tokenEndpoint: string | null; source: string };

export const ENV_KEY = "MYDROPS_API_KEY";
export const CONFIG_LABEL = "~/.mydrops/config.json";

export const configPath = (home: string) => path.join(home, ".mydrops", "config.json");

export function readConfig(home: string): Config {
  const file = configPath(home);
  if (!existsSync(file)) return {};
  try {
    const c = JSON.parse(readFileSync(file, "utf8"));
    return c && typeof c === "object" && !Array.isArray(c) ? (c as Config) : {};
  } catch {
    return {};
  }
}

/** Merge `patch` into the saved config. Fields set to undefined are removed. */
export function saveConfig(home: string, patch: Partial<Config>): Config {
  const file = configPath(home);
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const next: Config = { ...readConfig(home), ...patch, savedAt: new Date().toISOString() };
  for (const k of Object.keys(next) as (keyof Config)[]) if (next[k] === undefined) delete next[k];
  const tmp = file + ".tmp";
  writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", { mode: 0o600 });
  renameSync(tmp, file);
  try {
    chmodSync(file, 0o600);
  } catch {
    // Windows keeps the file in the user's own profile folder instead.
  }
  return next;
}

/** The fields that sign this CLI in; clearing them signs it out. */
export const NO_CREDENTIALS: Partial<Config> = { apiKey: undefined, accessToken: undefined, refreshToken: undefined };

/** MYDROPS_API_KEY first, then the saved key, then a saved browser sign-in. */
export function credentialsFrom(env: Record<string, string | undefined>, config: Config): Credentials | null {
  const fromEnv = env[ENV_KEY]?.trim();
  if (fromEnv) return { kind: "key", apiKey: fromEnv, source: ENV_KEY };
  if (config.apiKey) return { kind: "key", apiKey: config.apiKey, source: CONFIG_LABEL };
  if (config.accessToken) {
    return {
      kind: "token",
      accessToken: config.accessToken,
      refreshToken: config.refreshToken ?? null,
      clientId: config.clientId ?? null,
      tokenEndpoint: config.tokenEndpoint ?? null,
      source: CONFIG_LABEL,
    };
  }
  return null;
}

/** "mdk_…a1b2", as MyDrops shows keys: enough to tell them apart, never enough to use one. */
export function maskKey(key: string): string {
  if (key.length < 12) return "…";
  const prefix = key.startsWith("mdk_") ? "mdk_" : key.slice(0, 4);
  return `${prefix}…${key.slice(-4)}`;
}
