// One thin call over the REST client per command. --json prints the API's answer as it is and
// nothing else; without it, short lines: the drop's title, its link in MyDrops, its category
// and project.
import { createHash } from "node:crypto";
import { createReadStream, readFileSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";

import { seg } from "./api.ts";
import type { Api } from "./api.ts";
import type { Filing, Parsed } from "./args.ts";
import type { Credentials } from "./config.ts";
import type { Deps } from "./deps.ts";
import { EXIT } from "./deps.ts";
import { askLines, cardLines, categoryLines, clean, changesLines, colorLine, digestLines, dropLines, libraryLines, meLines, one, plural, projectLine, relatedLines, resurfaceLines, searchLines, stillLine, titleOf, viewLines } from "./format.ts";
import type { AskBody, Resurface } from "./format.ts";
import type { Card, Category, Color, Digest, Drop, Library, Me, Page, Project, Related, SearchBody, View } from "./format.ts";
import { credentialsLine } from "./signin.ts";
import { skillExport } from "./skill-export.ts";
import { runSyncCommand } from "./sync-commands.ts";

/** A failure the person can act on, printed as it is (exit 1). */
export class CliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliError";
  }
}

type ApiCommand = Exclude<Parsed, { cmd: "help" | "version" | "init" | "login" | "logout" }>;

interface Saved {
  drop?: Card;
  created?: boolean;
  /** The drops this link's read brought in (links inside it); [] for an agent's new save. */
  connected?: Card[];
  /** With --replaces: the drop this save became a new revision of, and that revision. */
  replaced?: string;
  revision?: number;
  filed?: { category?: string | null; project?: string | null; tags?: string[]; by?: string };
  read_status?: string;
  read_expected_by?: string;
  /** With --if-exists update: what the save replaced on the drop the library had. */
  applied?: { replaced?: string[] };
}

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  svg: "image/svg+xml",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  html: "text/html",
  htm: "text/html",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  mp4: "video/mp4",
  mov: "video/quicktime",
};

/** The first Markdown H1 ("# Title") in a text, if there is one. */
export function firstH1(text: string): string | undefined {
  const m = text.match(/^ {0,3}#[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/m);
  const title = m?.[1]?.trim();
  return title ? title : undefined;
}

export const mimeOf = (file: string) => MIME[path.extname(file).slice(1).toLowerCase()] ?? "application/octet-stream";

function savedLines(r: Saved & Card, o: { update?: boolean } = {}): string[] {
  if (r.replaced) return [`Saved as revision ${r.revision ?? "?"} of ${one(r.replaced)}.`];
  const card = r.drop ?? r;
  const lines = [`${r.created === false ? "Already in your library" : "Saved"}: ${titleOf(card)}`, ...cardLines(card).slice(1)];
  const replaced = (r.applied?.replaced ?? []).filter((x) => x === "title" || x === "note");
  if (replaced.length) lines.push(`  Replaced its ${replaced.join(" and ")}.`);
  else if (o.update && r.created === false && Array.isArray(r.applied?.replaced)) lines.push("  Nothing to replace: its title and note are the same.");
  if (r.read_status === "pending" && r.read_expected_by && card.id) {
    // When to look again (read_check in the API): the time, in UTC.
    const at = new Date(r.read_expected_by).toISOString().slice(11, 16);
    lines.push(`  Still reading: run mydrops get ${one(card.id)} after ${at} UTC`);
  } else if (card.status === "new") lines.push("  MyDrops is still reading it and finishes filing it in the background.");
  const connected = r.connected ?? [];
  if (connected.length) lines.push(`  It brought in ${plural(connected.length, "connected drop")}:`, ...connected.map((c) => `    ${titleOf(c)}${c.id ? ` (${one(c.id)})` : ""}`));
  return lines;
}

function read(deps: Deps, file: string, what: string): { abs: string; bytes: Buffer } {
  const abs = path.resolve(deps.cwd, file);
  try {
    if (!statSync(abs).isFile()) throw new Error("not a file");
    return { abs, bytes: readFileSync(abs) };
  } catch {
    throw new CliError(`Could not read the ${what} ${abs}.`);
  }
}

const isMultipart = (u: Record<string, unknown>) => u.method === "multipart" || Boolean(u.multipart) || (typeof u.upload_id === "string" && typeof u.url !== "string");

/** The file's sha256, read in a stream so a large file never sits in memory whole. */
async function sha256Of(abs: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(abs)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/** How many parts go up at once, and how often one is tried before the upload is given up. */
const PART_CONCURRENCY = 4;
const PART_TRIES = 3;

/**
 * A multipart upload: sign the parts 100 at a time (POST /uploads/:id/parts), PUT each slice of
 * the file to its URL (a few at once, each tried up to three times), keep every etag, then
 * POST /uploads/:id/complete with them and the filing. On any failure the upload is cancelled.
 */
async function uploadInParts(api: Api, deps: Deps, abs: string, name: string, size: number, up: Record<string, unknown>, filing: Filing, key: string | undefined): Promise<Saved & Card> {
  const id = String(up.upload_id);
  const partSize = Number(up.part_size);
  const count = Number(up.parts) || Math.ceil(size / partSize);
  if (!Number.isFinite(partSize) || partSize <= 0 || count < 1) throw new CliError("MyDrops did not say how to send this file in parts. Run the command again.");
  const handle = await open(abs, "r");
  const etags: { part: number; etag: string }[] = [];
  try {
    const numbers = Array.from({ length: count }, (_, i) => i + 1);
    for (const group of batches(numbers)) {
      const signed = await api.post<{ parts: { part: number; url: string }[] }>(`/uploads/${seg(id)}/parts`, { parts: group });
      const urls = new Map(signed.parts.map((x) => [x.part, x.url]));
      let next = 0;
      const worker = async () => {
        while (next < group.length) {
          const part = group[next++]!;
          const url = urls.get(part);
          if (!url) throw new CliError(`MyDrops did not sign part ${part} of ${name}. Run the command again.`);
          const start = (part - 1) * partSize;
          const length = Math.min(partSize, size - start);
          const body = Buffer.alloc(length);
          await handle.read(body, 0, length, start);
          etags.push({ part, etag: await putPart(deps, url, body, part, name) });
        }
      };
      await Promise.all(Array.from({ length: Math.min(PART_CONCURRENCY, group.length) }, worker));
    }
  } catch (e) {
    await api.del(`/uploads/${seg(id)}`).catch(() => {});
    throw e;
  } finally {
    await handle.close();
  }
  etags.sort((a, b) => a.part - b.part);
  return api.post<Saved & Card>(`/uploads/${seg(id)}/complete`, { parts: etags, ...filing }, key);
}

/** One part to storage, tried up to PART_TRIES times; answers its etag. */
async function putPart(deps: Deps, url: string, body: Buffer, part: number, name: string): Promise<string> {
  let last = "";
  for (let attempt = 1; attempt <= PART_TRIES; attempt++) {
    try {
      const res = await deps.fetch(url, { method: "PUT", body });
      const etag = res.headers.get("etag");
      if (res.ok && etag) return etag;
      last = res.ok ? "no etag" : String(res.status);
    } catch (e) {
      last = (e as Error).message;
    }
  }
  throw new CliError(`The upload of part ${part} of ${name} was refused (${last}). Run the command again.`);
}

/**
 * POST /uploads, PUT the bytes to the signed URL with its headers, then POST /drops with the
 * upload_id and the filing. With --idempotency-key, both writes are keyed, so a retry of the
 * whole command reuses the upload and cannot save twice.
 */
async function saveFile(api: Api, deps: Deps, file: string, filing: Filing, json: boolean, key: string | undefined): Promise<number> {
  const abs = path.resolve(deps.cwd, file);
  let size: number;
  try {
    const st = statSync(abs);
    if (!st.isFile()) throw new Error("not a file");
    size = st.size;
  } catch {
    throw new CliError(`Could not read the file ${abs}.`);
  }
  const name = path.basename(abs);
  const up = await api.post<Record<string, unknown>>(
    "/uploads",
    { name, size, sha256: await sha256Of(abs), mime: mimeOf(name) },
    key ? `${key.slice(0, 248)}-upload` : undefined,
  );
  if (up.duplicate) {
    if (json) deps.out(JSON.stringify(up));
    else for (const l of savedLines({ drop: up.duplicate as Card, created: false })) deps.out(l);
    return EXIT.ok;
  }
  const id = String(up.upload_id ?? "");
  if (!id) throw new CliError("MyDrops did not start the upload. Run the command again.");
  if (isMultipart(up)) {
    const done = await uploadInParts(api, deps, abs, name, size, up, filing, key);
    if (json) deps.out(JSON.stringify(done));
    else for (const l of savedLines(done)) deps.out(l);
    return EXIT.ok;
  }
  const { bytes } = read(deps, file, "file");
  let put: Response;
  try {
    put = await deps.fetch(String(up.url), { method: String(up.method ?? "PUT"), headers: (up.headers ?? {}) as Record<string, string>, body: bytes });
  } catch (e) {
    throw new CliError(`The upload of ${name} did not reach storage (${(e as Error).message}). Run the command again.`);
  }
  if (!put.ok) throw new CliError(`The upload of ${name} was refused (${put.status}). Run the command again.`);
  const done = await api.post<Saved & Card>("/drops", { upload_id: id, ...filing }, key);
  if (json) deps.out(JSON.stringify(done));
  else for (const l of savedLines(done)) deps.out(l);
  return EXIT.ok;
}

/** The ids in groups of at most 100, one write each. */
export function batches<T>(items: T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** POST /drops/bulk-delete for every batch; what is done stays done if a later batch fails. */
interface Moved {
  trashed: string[];
  restored: Card[];
  /** Restored drops that went into the copy the library already had. */
  merged?: { from: string; into: string }[];
  /** Restored drops kept beside another copy of the same link or file: restored id → that copy. */
  duplicate_of?: Record<string, string>;
}

async function bulkDelete(api: Api, ids: string[], restore: boolean): Promise<Moved> {
  const out: Moved = { trashed: [], restored: [] };
  for (const b of batches(ids)) {
    const body = await api.post<Partial<Moved>>("/drops/bulk-delete", restore ? { ids: b, restore: true } : { ids: b });
    out.trashed.push(...(body?.trashed ?? []));
    out.restored.push(...(body?.restored ?? []));
    if (body?.merged?.length) (out.merged ??= []).push(...body.merged);
    if (body?.duplicate_of && Object.keys(body.duplicate_of).length) out.duplicate_of = { ...out.duplicate_of, ...body.duplicate_of };
  }
  return out;
}

/** What became of each restored drop that met another copy of itself. */
function copyLines(m: Moved): string[] {
  return [
    ...(m.merged ?? []).map((x) => `  ${one(x.from)} went into ${one(x.into)}, the copy your library already had.`),
    ...Object.entries(m.duplicate_of ?? {}).map(([from, other]) => `  ${one(from)} is back beside ${one(other)}, another copy of the same link or file.`),
  ];
}

interface ProfileSkill {
  id: string;
  role?: string;
  title?: string | null;
  description?: string | null;
  owner_reviewed?: boolean;
}

/** get_profile's skills: the person's own guidance for AI apps, instructions first, as MyDrops lists them. */
function skillLines(skills: ProfileSkill[]): string[] {
  if (!skills.length) return [];
  return [
    "",
    "Your skills and instructions for AI apps:",
    ...skills.map((x) => {
      const head = `  ${x.role === "instruction" ? "Instruction" : "Skill"}: ${one(x.title ?? "") || "(untitled)"} (${one(x.id)})`;
      const desc = x.description ? `: ${one(x.description).replace(/[.!?]+$/, "")}` : "";
      return `${head}${desc}.${x.owner_reviewed === false ? " An AI app changed it since you last reviewed it." : ""}`;
    }),
  ];
}

/** What the profile says first: the brief, that it's a draft, or that it's off. */
function briefLines(profile: { brief?: string; status?: string }): string[] {
  if (profile.status === "off") return ["Your profile is off, so AI apps don't get it. Turn it on in MyDrops, Settings, AI apps."];
  return [...clean(profile.brief ?? "").split("\n"), ...(profile.status === "draft" ? ["", "This is a draft MyDrops made from your library. Edit it in MyDrops, Settings, AI apps."] : [])];
}

interface ContextDrop {
  id?: string;
  title?: string | null;
  url?: string | null;
  snippet?: string | null;
  status?: string;
  why?: string[];
}

interface ContextBody {
  task?: string;
  profile?: { status?: string; brief?: string };
  skills?: ProfileSkill[];
  drops?: ContextDrop[];
  hint?: string | null;
  truncated?: boolean;
  left_out?: number;
}

/** get_context's why codes, as a person reads them. */
const WHY: Record<string, string> = { by_me: "you wrote it", favorite: "a favorite", pinned: "pinned", match: "matches the task" };

/** The brief, the skills and instructions, then the drops for the task with why each is there. */
function contextLines(task: string, c: ContextBody): string[] {
  const drops = c.drops ?? [];
  const lines = [...briefLines(c.profile ?? {}), ...skillLines(c.skills ?? []), ""];
  if (!drops.length) return [...lines, ...(c.hint ? [one(c.hint)] : []), `No drop fits "${one(task)}".`];
  lines.push(`Drops for "${one(task)}":`);
  for (const d of drops) {
    const why = (d.why ?? []).map((w) => WHY[w] ?? one(w)).filter(Boolean);
    lines.push(`${one(d.title) || "(untitled)"}${why.length ? `  (${why.join(", ")})` : ""}`);
    if (d.url) lines.push(`  ${one(d.url)}`);
    const snip = one(d.snippet);
    if (snip) lines.push(`  ${snip.length > 160 ? `${snip.slice(0, 159)}…` : snip}`);
    lines.push(...stillLine(d));
  }
  if (c.hint) lines.push(one(c.hint));
  if (c.truncated && c.left_out) lines.push(`${c.left_out} more left out to keep it short: mydrops search "${one(task)}" finds them.`);
  return lines;
}

const notFound = (asked: string[], got: string[]) => {
  const missing = asked.filter((id) => !got.includes(id));
  return missing.length ? [`Not found in this workspace: ${missing.join(", ")}`] : [];
};

export async function runApiCommand(p: ApiCommand, api: Api, creds: Credentials, deps: Deps): Promise<number> {
  const print = (body: unknown, lines: () => string[]) => {
    if (p.json) deps.out(JSON.stringify(body));
    else for (const l of lines()) deps.out(l);
  };
  switch (p.cmd) {
    case "whoami": {
      const me = await api.get<Me>("/me");
      print(me, () => [...meLines(me), credentialsLine(creds)]);
      return EXIT.ok;
    }
    case "profile": {
      const body = await api.get<{ brief?: string; status?: string; skills?: ProfileSkill[] }>("/profile");
      print(body, () => [...briefLines(body), ...skillLines(body.skills ?? [])]);
      return EXIT.ok;
    }
    case "context": {
      const body = await api.get<ContextBody>("/context", { task: p.task, ...(p.limit !== undefined ? { limit: p.limit } : {}) });
      print(body, () => contextLines(p.task, body));
      return EXIT.ok;
    }
    case "ask": {
      const body = await api.get<AskBody>("/ask", p.query);
      print(body, () => askLines(String(p.query.q), body));
      return EXIT.ok;
    }
    case "resurface": {
      const body = await api.get<Resurface>("/resurface");
      print(body, () => resurfaceLines(body));
      return EXIT.ok;
    }
    case "library": {
      const lib = await api.get<Library>("/library");
      print(lib, () => libraryLines(lib));
      return EXIT.ok;
    }
    case "search": {
      const body = await api.get<SearchBody>("/search", p.query);
      print(body, () => searchLines(String(p.query.q), body));
      return EXIT.ok;
    }
    case "ls": {
      const body = await api.get<Page>("/drops", p.query);
      print(body, () => changesLines(body));
      return EXIT.ok;
    }
    case "get": {
      const body = await api.get<Drop>(`/drops/${seg(p.id)}`, {
        ...(p.from !== undefined ? { from: p.from } : {}),
        ...(p.revision !== undefined ? { revision: p.revision } : {}),
        ...(p.raw ? { raw: true } : {}),
        ...(p.markRead ? { mark_read: true } : {}),
      });
      print(body, () => dropLines(body));
      return EXIT.ok;
    }
    case "pull":
    case "push":
    case "log":
    case "diff":
    case "revision-restore":
      return runSyncCommand(p, api, deps, print);
    case "skill-export":
      return skillExport(p, api, deps, print);
    case "digest": {
      const body = await api.get<Digest>("/digest", p.query);
      print(body, () => digestLines(body));
      return EXIT.ok;
    }
    case "related": {
      const body = await api.get<Related>(`/drops/${seg(p.id)}/related`, p.limit !== undefined ? { limit: p.limit } : {});
      print(body, () => relatedLines(p.id, body));
      return EXIT.ok;
    }
    case "colors": {
      if (p.action === "list") {
        const body = await api.get<{ data?: Color[] }>("/colors");
        print(body, () => (body.data ?? []).map(colorLine));
      } else {
        const body = await api.post<{ color?: Color } & Color>("/colors", { name: p.name, hex: p.hex });
        print(body, () => [`Created the color ${colorLine(body.color ?? body)}`]);
      }
      return EXIT.ok;
    }
    case "views": {
      const body = await api.get<{ data?: View[] }>("/views");
      print(body, () => (body.data?.length ? body.data.flatMap(viewLines) : ["No saved views yet. Save one from the library in the app."]));
      return EXIT.ok;
    }
    case "save": {
      if (p.file) return saveFile(api, deps, p.file, p.filing, p.json, p.idempotencyKey);
      let text = p.text;
      const filing = { ...p.filing };
      if (p.textFile) {
        const { abs, bytes } = read(deps, p.textFile, "text file");
        text = bytes.toString("utf8");
        if (!text.trim()) throw new CliError(`${abs} is empty.`);
        filing.title ??= firstH1(text) ?? path.basename(abs, path.extname(abs));
      }
      if (filing.replaces) {
        // A new revision of a drop needs the sha256 of the text it replaces (MyDrops refuses a guess).
        const base = await api.get<{ sha256?: string }>(`/drops/${seg(filing.replaces)}`, {
          raw: true,
          ...(filing.base_revision !== undefined ? { revision: filing.base_revision } : {}),
        });
        if (base.sha256) filing.base_sha256 = base.sha256;
      }
      const body = await api.post<Saved & Card>("/drops", { ...(p.url ? { url: p.url } : {}), ...(text !== undefined ? { text } : {}), ...filing }, p.idempotencyKey);
      print(body, () => savedLines(body, { update: filing.if_exists === "update" }));
      return EXIT.ok;
    }
    case "update": {
      // Only an Archive flag (removed, warned in main): nothing to change.
      if (!Object.keys(p.patch).length) return EXIT.ok;
      const body = await api.post<{ drops?: Card[] }>("/drops/bulk", { ids: p.ids, patch: p.patch }, p.idempotencyKey);
      const drops = body?.drops ?? [];
      print(body, () => [`Updated ${drops.length} drop${drops.length === 1 ? "" : "s"}.`, ...drops.flatMap(cardLines), ...notFound(p.ids, drops.map((d) => d.id ?? ""))]);
      return EXIT.ok;
    }
    case "trash": {
      const { trashed } = await bulkDelete(api, p.ids, false);
      print({ trashed }, () => [
        trashed.length
          ? `Moved ${trashed.length} drop${trashed.length === 1 ? "" : "s"} to the Trash. Bring ${trashed.length === 1 ? "it" : "them"} back with: mydrops restore ${trashed.join(" ")}`
          : "Nothing was moved to the Trash.",
        ...notFound(p.ids, trashed),
      ]);
      return EXIT.ok;
    }
    case "restore": {
      const moved = await bulkDelete(api, p.ids, true);
      const { restored } = moved;
      // A drop that went into another copy comes back as that copy's card.
      const back = [...restored.map((c) => c.id ?? ""), ...(moved.merged ?? []).map((x) => x.from)];
      const { trashed: _, ...body } = moved;
      print(body, () => [`Restored ${restored.length} drop${restored.length === 1 ? "" : "s"}.`, ...restored.flatMap(cardLines), ...copyLines(moved), ...notFound(p.ids, back)]);
      return EXIT.ok;
    }
    case "projects": {
      if (p.action === "list") {
        const body = await api.get<{ data?: Project[] }>("/projects");
        print(body, () => (body.data?.length ? body.data.map(projectLine) : ['No projects yet. Make one with: mydrops projects create "<name>"']));
      } else if (p.action === "create") {
        const body = await api.post<{ project?: Project } & Project>("/projects", { name: p.name });
        print(body, () => [`Created the project ${projectLine(body.project ?? body)}`]);
      } else if (p.action === "rename") {
        const body = await api.patch<{ project?: Project } & Project>(`/projects/${seg(p.id!)}`, { name: p.name });
        print(body, () => [`Renamed: ${projectLine(body.project ?? body)}`]);
      } else {
        // The name, for the message; the delete goes ahead without it.
        const known = p.json ? null : await api.get<{ data?: Project[] }>("/projects").catch(() => null);
        const name = known?.data?.find((x) => x.id === p.id)?.name;
        await api.del(`/projects/${seg(p.id!)}`);
        print({ deleted: p.id }, () => [`Deleted the project ${one(name || p.id)}. Its drops are still in your library.`]);
      }
      return EXIT.ok;
    }
    case "categories": {
      if (p.action === "list") {
        const body = await api.get<{ data?: Category[] }>("/categories");
        print(body, () => (body.data ?? []).flatMap(categoryLines));
      } else if (p.action === "create") {
        const body = await api.post<{ category?: Category } & Category>("/categories", p.body);
        print(body, () => ["Created the category:", ...categoryLines(body.category ?? body)]);
      } else if (p.action === "update") {
        const body = await api.patch<{ category?: Category } & Category>(`/categories/${seg(p.slug!)}`, p.body);
        print(body, () => ["Updated the category:", ...categoryLines(body.category ?? body)]);
      } else {
        await api.del(`/categories/${seg(p.slug!)}`);
        print({ deleted: p.slug, moved_to: "other" }, () => [`Deleted the category ${one(p.slug)}. Its drops moved to Other.`]);
      }
      return EXIT.ok;
    }
  }
}
