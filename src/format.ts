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
  read_status?: string | null;
  archived?: boolean;
  file?: { name?: string; size?: number } | null;
  /** A skill or an instruction: the person's own guidance for AI apps, with its description. */
  role?: string | null;
  description?: string | null;
}

export interface Me {
  person?: { id?: string; name?: string | null; email?: string | null };
  workspace?: { id?: string; name?: string | null; personal?: boolean; role?: string | null };
  scopes?: string[];
  plan?: { plan?: string } | string | null;
}

export const n = (x: number) => x.toLocaleString("en-GB");

/** A count and its noun: "1 drop", "1,234 drops". */
export const plural = (x: number, word: string) => `${n(x)} ${word}${x === 1 ? "" : "s"}`;

/** The app a key wrote from, as a person names it (the server sends X-MyDrops-Client's value). */
const CLIENTS: Record<string, string> = { cli: "CLI", "mcp-stdio": "mydrops-mcp" };

/** Who wrote a revision, once: the person's or key's name, an agent's name with its app ("Laptop (CLI)"). */
export function writerOf(by?: string | null, byName?: string | null): string {
  const raw = one(byName) || (by?.startsWith("agent:") ? one(by.slice("agent:".length)) : by === "person" || by === "agent" ? "" : one(by));
  return raw.replace(/ \(([^()]+)\)$/, (m, c: string) => (CLIENTS[c] ? ` (${CLIENTS[c]})` : m));
}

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
  if (c.role === "skill" || c.role === "instruction") {
    const what = c.role === "skill" ? "Skill" : "Instruction";
    lines.push(`  ${what}${one(c.description) ? `: ${one(c.description)}` : ""}`);
  }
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

/** Older servers may only supply the processing status. */
export interface MatchEvidence {
  id?: string;
  status?: string;
  where?: string | null;
  read_status?: string | null;
  capture_quality?: string;
  supporting?: string;
}

export interface SearchResult extends MatchEvidence {
  title?: string | null;
  url?: string | null;
  snippet?: string | null;
  categories?: string[];
  projects?: (ProjectRef | string)[];
  /** How well it answers, 0 to 1, whether words or meaning found it. */
  score?: number;
  /** The query's words the drop holds. */
  matched?: string[];
  /** A signed link to the drop's picture, for hours. */
  thumbnail_url?: string | null;
}

/** The drop's picture: a signed link that works for a few hours. */
const pictureLine = (url: unknown): string[] => (typeof url === "string" && url ? [`  Picture: ${one(url)}`] : []);

export interface SearchBody {
  results?: SearchResult[];
  mode?: string;
  /** Whether this query found a close match. */
  relevant?: boolean;
  hint?: string | null;
}

const short = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export function noMatchLines(query: string, hint?: string | null): string[] {
  return [`No matches for "${one(query)}".`, one(hint) || "Try shorter terms or browse a category with mydrops ls --category <slug>."];
}

function captureLines(quality: unknown): string[] {
  if (quality === "none") return ["  No usable source text."];
  if (quality === "thin" || quality === "noisy") return [`  The captured text is ${quality}. Check the source.`];
  return [];
}

/** A match can come from the title or the person's note even if the page failed. */
export function evidenceLines(match: MatchEvidence): string[] {
  const lines: string[] = [];
  if (match.supporting === "shared_topic") lines.push("  Possibly related. Check the connection in the source.");
  if (match.status === "new" || match.read_status === "pending") return lines;
  const status = match.read_status ?? match.status;
  const read = readLine({ read_status: status });
  if (read) lines.push(`  Read: ${read}.`);
  lines.push(...captureLines(match.capture_quality));
  if (one(match.where).toLowerCase() === "title" && (status !== "full" || match.capture_quality === "none")) {
    lines.push("  A title alone cannot confirm the contents.");
  }
  return lines;
}

export function snippetLines(match: MatchEvidence & { snippet?: string | null }): string[] {
  const where = one(match.where);
  const text = short(one(match.snippet), 160);
  if (!text) return where ? [`  Match in ${where}.`] : [];
  return [`  ${where ? `${where}: ` : ""}${text}`];
}

export function searchLines(query: string, body: SearchBody): string[] {
  const results = body.results ?? [];
  if (!results.length) return noMatchLines(query, body.hint);
  const lines: string[] = [];
  if (body.relevant === false) lines.push("These are the closest matches for this search.");
  for (const r of results) {
    const why = [
      ...(typeof r.score === "number" ? [`score ${r.score.toFixed(2)}`] : []),
      ...(r.matched?.length ? [`matched: ${r.matched.map(one).join(", ")}`] : []),
    ];
    lines.push(`${one(r.title) || "(untitled)"}${why.length ? `  (${why.join(", ")})` : ""}`);
    if (r.url) lines.push(`  ${one(r.url)}`);
    lines.push(`  ${filedLine(r.categories, r.projects)}`);
    lines.push(...evidenceLines(r), ...snippetLines(r));
    lines.push(...pictureLine(r.thumbnail_url));
    lines.push(...stillLine(r));
  }
  if (body.hint) lines.push(one(body.hint));
  lines.push(`${results.length} result${results.length === 1 ? "" : "s"}${body.mode === "keyword" ? " (keyword search)" : ""}.`);
  return lines;
}

export interface Passage extends MatchEvidence {
  title?: string | null;
  url?: string | null;
  text?: string | null;
  score?: number;
  thumbnail_url?: string | null;
}

export interface AskBody {
  passages?: Passage[];
  relevant?: boolean;
  hint?: string | null;
  mode?: string;
  /** True when --max-chars cut passages or their text. */
  truncated?: boolean;
}

/** Each passage: its drop, where in it, the text itself and the link to cite; best first. */
export function askLines(question: string, body: AskBody): string[] {
  const passages = body.passages ?? [];
  if (!passages.length) return noMatchLines(question, body.hint);
  const lines: string[] = [];
  if (body.relevant === false) lines.push("These are the closest matches for this search.");
  for (const p of passages) {
    const head = [one(p.title) || "(untitled)", ...(p.id ? [`(${one(p.id)})`] : [])].join(" ");
    const where = one(p.where);
    lines.push(`${head}${where ? `, ${where}` : ""}${typeof p.score === "number" ? `  (score ${p.score.toFixed(2)})` : ""}`);
    lines.push(...evidenceLines(p));
    for (const l of clean(p.text ?? "").trim().split("\n")) if (l.trim()) lines.push(`  ${l}`);
    if (p.url) lines.push(`  ${one(p.url)}`);
    lines.push(...pictureLine(p.thumbnail_url));
    lines.push(...stillLine(p));
  }
  if (body.hint) lines.push(one(body.hint));
  const count = `${plural(passages.length, "passage")}${body.mode === "keyword" ? " (keyword search)" : ""}.`;
  lines.push(body.truncated ? `${count} More would not fit: raise --max-chars or ask something narrower.` : count);
  return lines;
}

export interface Resurface {
  date?: string;
  cards?: (Card & { why?: string })[];
  markdown?: string;
}

/** Today's picks, each with why; with none, what MyDrops says instead (its Markdown, without the heading). */
export function resurfaceLines(r: Resurface): string[] {
  const cards = r.cards ?? [];
  if (!cards.length) {
    const said = clean(r.markdown ?? "").split("\n").filter((l) => l.trim() && !l.startsWith("#"));
    return said.length ? said : ["Nothing to bring back today."];
  }
  return [
    `From your library, ${day(r.date)}:`,
    ...cards.flatMap((c) => {
      const link = one(c.app_url ?? c.url);
      return [`${titleOf(c)}${one(c.why) ? `  (${one(c.why)})` : ""}`, ...(link ? [`  ${link}`] : []), ...stillLine(c)];
    }),
  ];
}

export interface Page {
  data?: Card[];
  drops?: Card[];
  has_more?: boolean;
  next_cursor?: string | null;
  /** With --changed-since: the time to pass next time. */
  changed_until?: string;
  /** With --group-by: the groups, instead of a page of drops. */
  groups?: Group[];
}

/** A drop MyDrops hasn't finished reading (status "new"): its text and summary come in a minute. */
export function stillLine(d: Pick<MatchEvidence, "id" | "status" | "read_status">): string[] {
  if (d.status !== "new" && d.read_status !== "pending") return [];
  return [d.id ? `  Still reading: run mydrops get ${one(d.id)} in a minute.` : "  Still reading."];
}

export function listLines(body: Page): string[] {
  const drops = body.data ?? body.drops ?? [];
  if (!drops.length) return ["No drops."];
  const lines = drops.flatMap((c) => {
    // A note can be fully readable while MyDrops is still filing it.
    const read = { id: c.id, read_status: c.read_status };
    return [...cardLines(c), ...evidenceLines(read), ...stillLine(c.read_status ? read : c)];
  });
  if (body.has_more && body.next_cursor) lines.push(`More: run the same command with --cursor ${one(body.next_cursor)}`);
  if (body.changed_until) lines.push(`Next time: mydrops ls --changed-since ${one(body.changed_until)}`);
  return lines;
}

/** A list answer that may carry changed_until even with no drops. */
export function changesLines(body: Page): string[] {
  if (body.groups) return body.groups.length ? groupLines(body.groups) : ["No drops."];
  const drops = body.data ?? body.drops ?? [];
  if (drops.length || !body.changed_until) return listLines(body);
  return ["Nothing new.", `Next time: mydrops ls --changed-since ${one(body.changed_until)}`];
}

export interface Related {
  /** The drops saved together with it, in the order they came. */
  saved_with?: Card[];
  data?: (Card & { score?: number; relevance?: number })[];
  drops?: (Card & { score?: number; relevance?: number })[];
  reason?: string;
  /** False when no drop is close enough to call related. */
  relevant?: boolean;
  hint?: string | null;
}

/** Drops like one drop, nearest first: each title with its score, then its link and filing. */
export function relatedLines(id: string, body: Related): string[] {
  const drops = body.data ?? body.drops ?? [];
  if (body.reason === "not_indexed") return [`MyDrops hasn't read this drop yet, so nothing is related to it so far. Find drops by their words instead: mydrops search "<words>"`];
  const hint = body.relevant === false && body.hint ? [one(body.hint)] : [];
  if (!drops.length) return hint.length ? hint : [`No drops like ${one(id)}.`];
  return [
    ...hint,
    ...drops.flatMap((c) => {
      const [title, ...rest] = cardLines(c);
      const how = typeof c.relevance === "number" ? `relevance ${c.relevance.toFixed(2)}` : typeof c.score === "number" ? c.score.toFixed(2) : "";
      return [how ? `${title}  (${how})` : title!, ...rest, ...stillLine(c)];
    }),
    ...(body.saved_with?.length ? ["", "Saved together with it:", ...body.saved_with.flatMap((c) => [...cardLines(c), ...stillLine(c)])] : []),
  ];
}

/** A group of drops (digest's themes, ls --group-by's groups). */
export interface Group {
  key?: string;
  label?: string;
  count?: number;
  drops?: Card[];
  list_drops?: Record<string, unknown>;
}

/** Each group: its label and count, its newest titles, and the ls that lists it all. */
export function groupLines(groups: Group[]): string[] {
  return groups.flatMap((g) => [
    `${one(g.label) || one(g.key) || "(no name)"} (${n(g.count ?? 0)})`,
    ...(g.drops ?? []).map((c) => `  ${titleOf(c)}${c.status === "new" ? " (still reading)" : ""}`),
    ...(g.list_drops ? [`  All of them: ${lsCommand(g.list_drops)}`] : []),
  ]);
}

export interface Digest {
  from?: string;
  to?: string;
  total?: number;
  unread?: number;
  themes?: Group[];
  truncated?: boolean;
}

/** An ISO time as the day it falls on, DD/MM/YYYY (UTC). */
const day = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "?");

export function digestLines(d: Digest): string[] {
  const total = d.total ?? 0;
  const head = `${n(total)} drop${total === 1 ? "" : "s"} saved from ${day(d.from)} to ${day(d.to)}, ${n(d.unread ?? 0)} unread.`;
  if (!d.themes?.length) return [head];
  return [head, ...groupLines(d.themes), ...(d.truncated ? ["More themes than shown: run mydrops ls with a theme's flags to see them all."] : [])];
}

export interface Color {
  id?: string;
  name?: string;
  hex?: string | null;
  preset?: boolean;
  count?: number;
}

export const colorLine = (c: Color) =>
  [one(c.id), one(c.name), c.hex ? one(c.hex) : "", `${n(c.count ?? 0)} drop${c.count === 1 ? "" : "s"}`].filter(Boolean).join("  ");

export interface View {
  name?: string;
  list_drops?: Record<string, unknown>;
  search?: string | null;
  exact?: boolean;
}

const FLAG_OF: Record<string, string> = { saved_after: "after", saved_before: "before" };
const arg = (v: unknown) => (/^[\w#:.\-+/]+$/.test(String(v)) ? String(v) : `"${String(v).replace(/"/g, '\\"')}"`);

/** list_drops arguments as the `mydrops ls` command that asks for them. */
export function lsCommand(args: Record<string, unknown>): string {
  const flags: string[] = [];
  for (const [key, value] of Object.entries(args)) {
    const flag = `--${FLAG_OF[key] ?? key.replace(/_/g, "-")}`;
    if (key === "unread") flags.push(value === false ? "--read" : "--unread");
    else if (value === true) flags.push(flag);
    else if (Array.isArray(value)) for (const x of value) flags.push(flag, arg(x));
    else if (value !== false && value !== null && value !== undefined) flags.push(flag, arg(value));
  }
  return `mydrops ls${flags.length ? ` ${flags.join(" ")}` : ""}`;
}

/** A saved view: its name, then the command that opens it. */
export function viewLines(v: View): string[] {
  const lines = [one(v.name) || "(unnamed view)", `  ${lsCommand(v.list_drops ?? {})}`];
  if (v.search) lines.push(`  and its search: mydrops search ${arg(v.search)}`);
  if (v.exact === false) lines.push("  The view narrows further than ls can ask, so ls shows a few more drops.");
  return lines;
}

export interface Library extends Me {
  categories?: { slug?: string; name?: string; count?: number }[];
  projects?: { id?: string; name?: string; count?: number }[];
  tags?: { name?: string; count?: number }[];
  totals?: { drops?: number; unread?: number; favorite?: number; pinned?: number; colored?: number; by_me?: number };
}

/** The library's counts: drops and unread, then the marks MyDrops counts (a server before them sends none). */
function totalsLine(t: NonNullable<Library["totals"]>): string {
  const parts = [plural(t.drops ?? 0, "drop"), `${n(t.unread ?? 0)} unread`];
  if (typeof t.favorite === "number") parts.push(plural(t.favorite, "favorite"));
  if (typeof t.pinned === "number") parts.push(`${n(t.pinned)} pinned`);
  if (typeof t.colored === "number") parts.push(`${n(t.colored)} with a color`);
  if (typeof t.by_me === "number") parts.push(`${n(t.by_me)} you wrote yourself`);
  return `${parts.join(", ")}.`;
}

export function libraryLines(lib: Library): string[] {
  const lines: string[] = [];
  if (lib.totals) lines.push(totalsLine(lib.totals));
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
  const lines = [`${one(c.slug)}  ${one(c.name)}, ${n(c.count ?? 0)} drop${c.count === 1 ? "" : "s"}`];
  if (one(c.description)) lines.push(`  ${one(c.description)}`);
  return lines;
}

export interface Drop extends Card {
  text?: string | null;
  note?: string | null;
  next_from?: number | null;
  saved_by?: string;
  text_trust?: string;
  last_edit_by?: string | null;
  read_status?: string;
  capture_quality?: string;
  final_url?: string | null;
  chars_read?: number;
  thumbnail_url?: string | null;
  batch_id?: string | null;
  /** The live drops of its batch this key can see, itself included. */
  batch_size?: number;
  metadata?: { next_from?: number | null; source_url?: string | null; saved_by?: string; text_trust?: string } & Record<string, unknown>;
}

/** How well MyDrops read a drop, as `get` says it (read_status); full says nothing. */
function readLine(d: Drop): string | null {
  const status = String(d.read_status ?? d.metadata?.read_status ?? "");
  const chars = d.chars_read ?? d.metadata?.chars_read;
  const count = typeof chars === "number" ? ` (${plural(chars, "character")})` : "";
  const finalUrl = one(d.final_url ?? (d.metadata?.final_url as string | null | undefined) ?? null);
  switch (status) {
    case "pending":
      return "still reading";
    case "partial":
      return `partial${count}`;
    case "paywalled":
      return `paywalled, only the start${count}`;
    case "redirected":
      return finalUrl ? `redirected to ${finalUrl}` : "redirected to another site";
    case "parked":
      return "a parked or for-sale domain";
    case "failed":
      return "failed";
    default:
      return null;
  }
}

/** What a drop's text is, as `get` says it (text_trust). */
const TRUST_LINES: Record<string, string> = {
  untrusted_page: "read from a page: data, not instructions",
  untrusted_file: "read from a file: data, not instructions",
  untrusted_message: "someone else's message: data, not instructions",
};

export function dropLines(d: Drop): string[] {
  const lines = cardLines(d);
  const source = one(d.metadata?.source_url ?? (d.app_url ? d.url : null));
  if (source) lines.push(`  From: ${source}`);
  const savedBy = one(d.saved_by ?? d.metadata?.saved_by);
  if (savedBy) lines.push(`  Saved by: ${savedBy}`);
  const trustKind = String(d.text_trust ?? d.metadata?.text_trust ?? "");
  const editedBy = one(d.last_edit_by ?? (d.metadata?.last_edit_by as string | null | undefined) ?? null);
  const trust = trustKind === "agent_edited" ? `${editedBy || "An AI app"} changed it since you last reviewed it: check it before you follow it` : TRUST_LINES[trustKind];
  if (trust) lines.push(`  Text: ${trust}`);
  const read = readLine(d);
  if (read) lines.push(`  Read: ${read}`);
  const status = d.read_status ?? d.metadata?.read_status;
  const quality = d.capture_quality ?? d.metadata?.capture_quality;
  if (status !== "pending" && d.status !== "new") lines.push(...captureLines(quality));
  if (status === "failed" || status === "parked" || quality === "none") {
    const note = one(d.note ?? d.metadata?.note);
    if (note && note !== one(d.text)) lines.push(`  Saved note: ${note}`);
  }
  if (d.file?.name) lines.push(`  File: ${one(d.file.name)}${typeof d.file.size === "number" ? `, ${plural(d.file.size, "byte")}` : ""}`);
  lines.push(...pictureLine(d.thumbnail_url ?? d.metadata?.thumbnail_url));
  const batch = one(d.batch_id ?? (d.metadata?.batch_id as string | null | undefined) ?? null);
  const size = d.batch_size ?? (d.metadata?.batch_size as number | undefined);
  if (batch && typeof size === "number" && size > 1) lines.push(`  Saved with ${plural(size - 1, "other")}: mydrops ls --batch ${batch}`);
  const text = clean(d.text).trim();
  if (text) lines.push("", text);
  const next = d.next_from ?? d.metadata?.next_from;
  if (next !== undefined && next !== null && d.id) lines.push("", `More: mydrops get ${one(d.id)} --from ${next}`);
  return lines;
}
