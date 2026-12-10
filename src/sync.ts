// What pull, push, diff and log need without the network: a line diff (Myers), its git-style
// hunks, a three-way merge that marks what both sides changed, and the record of what was pulled.
//
// The record is .mydrops.json beside the pulled files, one entry per file name: the drop's id, the
// revision pulled and the file's sha256 then. It is a sidecar, not front matter, so a pulled file
// stays byte for byte what MyDrops holds: a SKILL.md keeps its own front matter, and JSON or code
// stays valid.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const STATE_FILE = ".mydrops.json";

export interface Pulled {
  id: string;
  revision: number;
  /** The file as pulled, hashed here: whether it changed since. */
  sha256: string;
  /** The server's sha256 of the unmasked text at that revision: push sends it as base_sha256. */
  base_sha256?: string;
  pulled_at?: string;
}

export interface State {
  about?: string;
  files: Record<string, Pulled>;
}

const ABOUT = "Written by mydrops pull: the drop and revision each file here came from. mydrops push reads it.";

export const sha256Text = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

/** The pull record of a folder; empty when nothing was pulled there. */
export function readState(dir: string): State {
  const file = path.join(dir, STATE_FILE);
  if (!existsSync(file)) return { files: {} };
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<State>;
    return { about: ABOUT, files: raw.files && typeof raw.files === "object" ? raw.files : {} };
  } catch {
    throw new Error(`The pull record ${STATE_FILE} in ${dir} is not valid JSON. Fix it, or delete it and pull the files again.`);
  }
}

/** Notes what a file was pulled from, keeping the folder's other records. */
export function recordPull(file: string, pulled: Pulled): void {
  const dir = path.dirname(file);
  const state = readState(dir);
  state.files[path.basename(file)] = { ...pulled, pulled_at: pulled.pulled_at ?? new Date().toISOString() };
  writeFileSync(path.join(dir, STATE_FILE), `${JSON.stringify({ about: ABOUT, files: state.files }, null, 2)}\n`);
}

/** The record of one file, if it was pulled. */
export function pulledOf(file: string): Pulled | undefined {
  return readState(path.dirname(file)).files[path.basename(file)];
}

// --- masked secrets ------------------------------------------------------------------------------

/** How MyDrops shows a secret to an agent: never the secret itself. */
export const MASK = (kind: string, n: number) => `[hidden: ${kind} #${n}]`;
const MASKS = /\[hidden: [^\]\n]+\]/g;

/** Masks in `text` that the pulled text didn't have: pushing one would save the mask, not a secret. */
export function newMasks(pulled: string, text: string): string[] {
  const had = new Set(pulled.match(MASKS) ?? []);
  return [...new Set((text.match(MASKS) ?? []).filter((m) => !had.has(m)))];
}

// --- the line diff -------------------------------------------------------------------------------

/** Lines with their line ends, so joining them gives the text back exactly. */
export const linesOf = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

export interface Op {
  kind: "=" | "-" | "+";
  line: string;
}

/** The shortest edit from a to b (Myers, O((N+M)D)). */
export function diffLines(a: string[], b: string[]): Op[] {
  const n = a.length;
  const m = b.length;
  const max = n + m;
  const off = max + 1;
  let v: Int32Array<ArrayBufferLike> = new Int32Array(2 * max + 3);
  const trace: Int32Array<ArrayBufferLike>[] = [];
  outer: for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[k - 1 + off]! < v[k + 1 + off]!) ? v[k + 1 + off]! : v[k - 1 + off]! + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[k + off] = x;
      if (x >= n && y >= m) break outer;
    }
  }
  const ops: Op[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    v = trace[d]!;
    const k = x - y;
    const prevK = k === -d || (k !== d && v[k - 1 + off]! < v[k + 1 + off]!) ? k + 1 : k - 1;
    const prevX = v[prevK + off]!;
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) ops.push({ kind: "=", line: a[--x]! }), y--;
    if (d > 0) {
      if (x === prevX) ops.push({ kind: "+", line: b[--y]! });
      else ops.push({ kind: "-", line: a[--x]! });
    }
  }
  return ops.reverse();
}

const show = (line: string) => line.replace(/\r?\n$/, "");

/** The change from `before` to `after` as git shows it: ---/+++ and hunks with 3 lines around. */
export function unifiedDiff(before: string, after: string, beforeLabel: string, afterLabel: string, context = 3): string[] {
  const ops = diffLines(linesOf(before), linesOf(after));
  const changed = ops.flatMap((op, i) => (op.kind === "=" ? [] : [i]));
  if (!changed.length) return [];
  const out = [`--- ${beforeLabel}`, `+++ ${afterLabel}`];
  let first = 0;
  while (first < changed.length) {
    let last = first;
    while (last + 1 < changed.length && changed[last + 1]! - changed[last]! <= 2 * context + 1) last++;
    const start = Math.max(0, changed[first]! - context);
    const end = Math.min(ops.length, changed[last]! + context + 1);
    const count = (from: number, to: number, side: "-" | "+") => ops.slice(from, to).filter((op) => op.kind === "=" || op.kind === side).length;
    const aLen = count(start, end, "-");
    const bLen = count(start, end, "+");
    const aStart = count(0, start, "-") + (aLen ? 1 : 0);
    const bStart = count(0, start, "+") + (bLen ? 1 : 0);
    out.push(`@@ -${aStart},${aLen} +${bStart},${bLen} @@`);
    for (const op of ops.slice(start, end)) out.push(`${op.kind === "=" ? " " : op.kind}${show(op.line)}`);
    first = last + 1;
  }
  return out;
}

// --- the three-way merge -------------------------------------------------------------------------

/** For each line of `base`, the line of `other` it stayed as, if it stayed. */
function matches(base: string[], other: string[]): (number | undefined)[] {
  const at: (number | undefined)[] = new Array(base.length);
  let i = 0;
  let j = 0;
  for (const op of diffLines(base, other)) {
    if (op.kind === "=") at[i++] = j++;
    else if (op.kind === "-") i++;
    else j++;
  }
  return at;
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((line, i) => line === b[i]);
const ended = (lines: string[]) => lines.map((l, i) => (i === lines.length - 1 && !l.endsWith("\n") ? `${l}\n` : l));

/**
 * `ours` and `theirs`, both changed from `base`, as one text: a change only one side made is taken,
 * a change both made the same way is taken once, and lines both changed differently are marked as
 * git marks them, ours first. `theirsLabel` names the other side ("revision 5").
 */
export function merge3(base: string, ours: string, theirs: string, theirsLabel: string): { text: string; conflicts: number } {
  const b = linesOf(base);
  const o = linesOf(ours);
  const t = linesOf(theirs);
  const inO = matches(b, o);
  const inT = matches(b, t);
  const out: string[] = [];
  let conflicts = 0;
  let i = 0;
  let oi = 0;
  let ti = 0;
  while (i <= b.length) {
    // The next base line both sides kept: everything before it is one chunk to resolve.
    let j = i;
    while (j < b.length && (inO[j] === undefined || inT[j] === undefined)) j++;
    const oEnd = j < b.length ? inO[j]! : o.length;
    const tEnd = j < b.length ? inT[j]! : t.length;
    const chunkB = b.slice(i, j);
    const chunkO = o.slice(oi, oEnd);
    const chunkT = t.slice(ti, tEnd);
    if (same(chunkO, chunkB)) out.push(...chunkT);
    else if (same(chunkT, chunkB) || same(chunkO, chunkT)) out.push(...chunkO);
    else {
      conflicts++;
      out.push("<<<<<<< yours\n", ...ended(chunkO), "=======\n", ...ended(chunkT), `>>>>>>> ${theirsLabel}\n`);
    }
    if (j >= b.length) break;
    out.push(b[j]!);
    i = j + 1;
    oi = oEnd + 1;
    ti = tEnd + 1;
  }
  return { text: out.join(""), conflicts };
}

/** Whether a text still holds merge marks from merge3. */
export const hasConflictMarks = (text: string) => /^<<<<<<< yours$/m.test(text) && /^>>>>>>> /m.test(text);
