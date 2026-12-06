// Short human lines for what the API answers. --json bypasses all of this. Text from drops is
// what the person saved, so control characters are stripped before it reaches the terminal.

export interface ProjectRef {
  id?: string;
  name?: string;
}

export interface Card {
  id?: string;
  kind?: string;
  title?: string | null;
  url?: string | null;
  app_url?: string | null;
  categories?: string[];
  tags?: string[];
  projects?: (ProjectRef | string)[];
  status?: string;
  archived?: boolean;
  file?: { name?: string; size?: number } | null;
}

export interface Me {
  person?: { id?: string; name?: string | null; email?: string | null };
  workspace?: { id?: string; name?: string | null; personal?: boolean; role?: string | null };
  scopes?: string[];
  plan?: { plan?: string } | string | null;
}

export const n = (x: number) => x.toLocaleString("en-GB");

/** Text without terminal control characters; tabs and new lines stay. */
export const clean = (s: unknown) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
/** One line: control characters out, runs of white space as one space. */
export const one = (s: unknown) => clean(s).replace(/\s+/g, " ").trim();

const projectName = (p: ProjectRef | string) => (typeof p === "string" ? p : (p.name ?? p.id ?? ""));

export function titleOf(c: Card): string {
  return one(c.title) || one(c.url) || one(c.file?.name) || "(untitled)";
}

/** "Category: design. Project: Redesign." */
export function filedLine(categories: string[] | undefined, projects: (ProjectRef | string)[] | undefined): string {
  const cats = (categories ?? []).map(one).filter(Boolean);
  const projs = (projects ?? []).map(projectName).map(one).filter(Boolean);
  const c = cats.length ? `${cats.length > 1 ? "Categories" : "Category"}: ${cats.join(", ")}.` : "No category yet.";
  return projs.length ? `${c} ${projs.length > 1 ? "Projects" : "Project"}: ${projs.join(", ")}.` : c;
}

/** A drop in three lines: its title, its link in MyDrops, its category and project. */
export function cardLines(c: Card): string[] {
  const lines = [titleOf(c)];
  const link = one(c.app_url ?? (c.id ? "" : c.url));
  if (link) lines.push(`  ${link}`);
  lines.push(`  ${filedLine(c.categories, c.projects)}`);
  return lines;
}

const planName = (p: Me["plan"]) => (typeof p === "string" ? p : (p?.plan ?? null));

export function whoLine(me: Me): string {
  const name = one(me.person?.name);
  const email = one(me.person?.email);
  const who = name && email ? `${name} (${email})` : name || email || "you";
  const ws = one(me.workspace?.name);
  const role = one(me.workspace?.role);
  return `Signed in as ${who}${ws ? `, in the workspace "${ws}"${role ? ` (${role})` : ""}` : ""}.`;
}

export function meLines(me: Me): string[] {
  const lines = [whoLine(me)];
  if (me.scopes?.length) lines.push(`Scopes: ${me.scopes.map(one).join(", ")}.`);
  const plan = planName(me.plan);
  if (plan) lines.push(`Plan: ${one(plan)}.`);
  return lines;
}

export interface SearchResult {
  id?: string;
  title?: string | null;
  url?: string | null;
  snippet?: string | null;
  categories?: string[];
  projects?: (ProjectRef | string)[];
  where?: string | null;
}

const short = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export function searchLines(query: string, body: { results?: SearchResult[]; mode?: string }): string[] {
  const results = body.results ?? [];
  if (!results.length) return [`Nothing found for "${one(query)}".`];
  const lines: string[] = [];
  for (const r of results) {
    lines.push(one(r.title) || "(untitled)");
    if (r.url) lines.push(`  ${one(r.url)}`);
    lines.push(`  ${filedLine(r.categories, r.projects)}`);
    const snip = one(r.snippet);
    if (snip) lines.push(`  ${r.where ? `${one(r.where)}: ` : ""}${short(snip, 160)}`);
  }
  lines.push(`${results.length} result${results.length === 1 ? "" : "s"}${body.mode === "keyword" ? " (keyword search)" : ""}.`);
  return lines;
}

export interface Page {
  data?: Card[];
  drops?: Card[];
  has_more?: boolean;
  next_cursor?: string | null;
}

export function listLines(body: Page): string[] {
  const drops = body.data ?? body.drops ?? [];
  if (!drops.length) return ["No drops."];
  const lines = drops.flatMap(cardLines);
  if (body.has_more && body.next_cursor) lines.push(`More: run the same command with --cursor ${one(body.next_cursor)}`);
  return lines;
}

export interface Library extends Me {
  categories?: { slug?: string; name?: string; count?: number }[];
  projects?: { id?: string; name?: string; count?: number }[];
  tags?: { name?: string; count?: number }[];
  totals?: { drops?: number; unread?: number };
}

export function libraryLines(lib: Library): string[] {
  const lines = [whoLine(lib)];
  if (lib.totals) lines.push(`${n(lib.totals.drops ?? 0)} drops, ${n(lib.totals.unread ?? 0)} unread.`);
  const cats = lib.categories ?? [];
  if (cats.length) lines.push(`Categories: ${cats.map((c) => `${one(c.slug)} (${n(c.count ?? 0)})`).join(", ")}.`);
  const projs = lib.projects ?? [];
  lines.push(projs.length ? `Projects: ${projs.map((p) => `${one(p.name)} (${n(p.count ?? 0)}, id ${one(p.id)})`).join(", ")}.` : "No projects yet.");
  const tags = (lib.tags ?? []).slice(0, 15);
  if (tags.length) lines.push(`Top tags: ${tags.map((t) => `${one(t.name)} (${n(t.count ?? 0)})`).join(", ")}.`);
  const plan = planName(lib.plan);
  if (plan) lines.push(`Plan: ${one(plan)}.`);
  return lines;
}

export interface Project {
  id?: string;
  name?: string;
  count?: number;
}

export const projectLine = (p: Project) => `${one(p.name)}  ${n(p.count ?? 0)} drop${p.count === 1 ? "" : "s"}  id ${one(p.id)}`;

export interface Category {
  slug?: string;
  name?: string;
  description?: string | null;
  auto_archive?: boolean;
  count?: number;
}

export function categoryLines(c: Category): string[] {
  const lines = [`${one(c.slug)}  ${one(c.name)}, ${n(c.count ?? 0)} drop${c.count === 1 ? "" : "s"}${c.auto_archive ? ", archived as they arrive" : ""}`];
  if (one(c.description)) lines.push(`  ${one(c.description)}`);
  return lines;
}

export interface Drop extends Card {
  text?: string | null;
  next_from?: number | null;
  metadata?: { next_from?: number | null; source_url?: string | null } & Record<string, unknown>;
}

export function dropLines(d: Drop): string[] {
  const lines = cardLines(d);
  const source = one(d.metadata?.source_url ?? (d.app_url ? d.url : null));
  if (source) lines.push(`  From: ${source}`);
  if (d.file?.name) lines.push(`  File: ${one(d.file.name)}${typeof d.file.size === "number" ? `, ${n(d.file.size)} bytes` : ""}`);
  const text = clean(d.text).trim();
  if (text) lines.push("", text);
  const next = d.next_from ?? d.metadata?.next_from;
  if (next !== undefined && next !== null && d.id) lines.push("", `More: mydrops get ${one(d.id)} --from ${next}`);
  return lines;
}
