// mydrops skill export: a skill as the folder the app's "Download as files" gives, <name>/SKILL.md
// (the note's exact text, frontmatter included) and each of its files at its path; an instruction
// as one <title>.md. Names follow the app's safeName; a file's path is checked again here, so
// nothing is written outside the skill's folder whatever the server sends (SKILLS.md, P2).
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { ApiError, seg } from "./api.ts";
import type { Api } from "./api.ts";
import type { Parsed } from "./args.ts";
import { CliError } from "./commands.ts";
import type { Deps } from "./deps.ts";
import { EXIT } from "./deps.ts";
import { fetchRaw } from "./sync-commands.ts";

type Export = Extract<Parsed, { cmd: "skill-export" }>;
type Print = (body: unknown, lines: () => string[]) => void;

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * A file or folder name as the app makes it: no reserved characters, no trailing dots, ≤100, and a
 * reserved Windows stem (the part before the first dot) gets a "-" after it: com1.txt → com1-.txt.
 */
export function safeName(name: string, fallback = "skill"): string {
  let s = name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, "-").trim();
  s = s.slice(0, 100).replace(/[. ]+$/, "");
  if (!s) return fallback;
  const dot = s.indexOf(".");
  const stem = dot === -1 ? s : s.slice(0, dot);
  return RESERVED.test(stem) ? `${stem}-${s.slice(stem.length)}` : s;
}

/** The frontmatter's name, if the text starts with one. */
function frontmatterName(text: string): string | undefined {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  const line = m?.[1]?.split(/\r?\n/).find((l) => /^name\s*:/.test(l));
  const value = line?.replace(/^name\s*:\s*/, "").trim().replace(/^(["'])(.*)\1$/, "$2");
  return value || undefined;
}

/** A file's path inside the skill's folder, each segment cleaned; undefined when it would leave it. */
function insidePath(raw: string): string[] | undefined {
  const parts = raw.replace(/\\/g, "/").trim().split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return undefined;
  return parts.map((p) => safeName(p, "file"));
}

interface SkillDrop {
  title?: string | null;
  role?: string | null;
  text: string;
  files?: { id: string; path: string }[];
}

export async function skillExport(p: Export, api: Api, deps: Deps, print: Print): Promise<number> {
  const drop = (await fetchRaw(api, p.id)) as unknown as SkillDrop;
  const base = path.resolve(deps.cwd, p.dir ?? ".");
  if (drop.role === "instruction") {
    const name = `${safeName(drop.title ?? "", "instruction")}.md`;
    const file = path.join(base, name);
    if (existsSync(file) && !p.force) throw new CliError(`${name} is there already.\nFix: export it somewhere else (mydrops skill export ${p.id} <dir>), or replace it with --force.`);
    mkdirSync(base, { recursive: true });
    writeFileSync(file, drop.text);
    print({ id: p.id, role: "instruction", file }, () => [`Exported ${drop.title ?? p.id} to ${file}.`]);
    return EXIT.ok;
  }
  if (drop.role !== "skill") throw new CliError(`Only a skill or an instruction exports as files. Use \`mydrops pull ${p.id}\` for any other drop.`);

  const name = safeName(frontmatterName(drop.text) ?? drop.title ?? "");
  const folder = path.join(base, name);
  // Every path is checked before anything is downloaded or written.
  const files = (drop.files ?? []).map((f) => {
    const parts = insidePath(f.path);
    const target = parts && path.join(folder, ...parts);
    if (!target || !target.startsWith(folder + path.sep)) {
      throw new CliError(`The skill's file "${f.path}" can't be written inside the skill's folder, so nothing was exported.\nFix: rename the file in MyDrops, then export again.`);
    }
    return { id: f.id, rel: parts!.join("/"), target };
  });
  if (existsSync(folder) && !p.force) {
    throw new CliError(`${name} is there already.\nFix: export it somewhere else (mydrops skill export ${p.id} <dir>), or replace its files with --force.`);
  }
  const bytes = await Promise.all(
    files.map(async (f) => {
      const link = await api.get<{ url: string }>(`/drops/${seg(f.id)}/file`).catch((e: unknown) => {
        // MyDrops holds a file back while it holds a secret its owner hasn't reviewed.
        if (e instanceof ApiError && e.code === "secret_held") {
          const fix = typeof e.fix === "string" && e.fix ? e.fix : "The owner can keep it or lock it in MyDrops › Secrets found.";
          throw new CliError(`"${f.rel}" holds a secret, so nothing was exported.\nFix: ${fix}`);
        }
        throw e;
      });
      // A signed link: fetched as is, never with the API key.
      const res = await deps.fetch(link.url);
      if (!res.ok) throw new CliError(`Couldn't download "${f.rel}" (HTTP ${res.status}).\nFix: run the export again; the link lasts 10 minutes.`);
      return Buffer.from(await res.arrayBuffer());
    }),
  );
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, "SKILL.md"), drop.text);
  files.forEach((f, i) => {
    mkdirSync(path.dirname(f.target), { recursive: true });
    writeFileSync(f.target, bytes[i]!);
  });
  const written = ["SKILL.md", ...files.map((f) => f.rel)];
  print({ id: p.id, role: "skill", folder, files: written }, () => [
    `Exported ${name} to ${folder}: SKILL.md${files.length ? ` and ${files.length} file${files.length === 1 ? "" : "s"}` : ""}.`,
  ]);
  return EXIT.ok;
}
