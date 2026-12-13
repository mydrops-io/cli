// mydrops as git for a drop: pull writes a note's or a text file's raw text to a file and records
// the revision; push sends it back as a new revision with that revision as base_revision, and a
// drop that moved on is a conflict (409) that pull --merge resolves; log, diff and restore
// --revision read and bring back the history. The API is /api/v1 (AGENT-ACCESS.md, "Revisions").
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { ApiError, seg } from "./api.ts";
import type { Api } from "./api.ts";
import type { Parsed } from "./args.ts";
import { UsageError } from "./args.ts";
import { CliError } from "./commands.ts";
import type { Deps } from "./deps.ts";
import { EXIT } from "./deps.ts";
import { one, writerOf } from "./format.ts";
import { hasConflictMarks, merge3, newMasks, pulledOf, readState, recordPull, sha256Text, unifiedDiff } from "./sync.ts";

type SyncCommand = Extract<Parsed, { cmd: "pull" | "push" | "log" | "diff" | "revision-restore" }>;

interface RawDrop {
  id?: string;
  kind?: string;
  title?: string | null;
  file?: { name?: string } | null;
  text: string;
  revision: number;
  updated_by?: string;
  /** With raw: the server's sha256 of the unmasked text. */
  sha256?: string;
}

/** A drop's raw text at a revision (the latest when none is given), every page of it. */
export async function fetchRaw(api: Api, id: string, revision?: number): Promise<RawDrop> {
  let text = "";
  let from: number | null = 0;
  let first: (RawDrop & { next_from?: number | null }) | undefined;
  while (from !== null) {
    const page: RawDrop & { next_from?: number | null } = await api.get(`/drops/${seg(id)}`, { raw: true, ...(revision !== undefined ? { revision } : {}), ...(from ? { from } : {}) });
    first ??= page;
    text += page.text ?? "";
    from = typeof page.next_from === "number" ? page.next_from : null;
  }
  return { ...first!, text };
}

const titleOf = (d: { title?: string | null }, id: string) => one(d.title) || id;

/** A file name for a drop: its file's name, or its title with .md. */
function nameFor(d: RawDrop, id: string): string {
  if (d.kind === "file" && d.file?.name) return path.basename(d.file.name);
  const base = one(d.title).replace(/[\\/:*?"<>|]+/g, "-").replace(/^[.\s-]+|[.\s-]+$/g, "");
  return `${base || id}.md`;
}

/** A target that is a pulled file, or a drop id. */
function targetOf(deps: Deps, target: string): { id: string; file?: string; display?: string; revision?: number } {
  const file = path.resolve(deps.cwd, target);
  const pulled = existsSync(file) ? pulledOf(file) : undefined;
  return pulled ? { id: pulled.id, file, display: target, revision: pulled.revision } : { id: target };
}

const pushHint = (name: string, message?: string) => `mydrops push ${name} -m "${message ?? "<what changed>"}"`;

async function pull(p: Extract<SyncCommand, { cmd: "pull" }>, api: Api, deps: Deps, print: Print): Promise<number> {
  const latest = await fetchRaw(api, p.id);
  const name = p.file ?? nameFor(latest, p.id);
  const file = path.resolve(deps.cwd, name);
  const pulled = existsSync(file) ? pulledOf(file) : undefined;
  const local = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  const changed = local !== undefined && (!pulled || pulled.id !== p.id || sha256Text(local) !== pulled.sha256);
  const record = () => recordPull(file, { id: p.id, revision: latest.revision, sha256: sha256Text(latest.text), ...(latest.sha256 ? { base_sha256: latest.sha256 } : {}) });

  if (changed && p.merge && pulled?.id === p.id) {
    const base = await fetchRaw(api, p.id, pulled.revision);
    const merged = merge3(base.text, local!, latest.text, `revision ${latest.revision}`);
    writeFileSync(file, merged.text);
    record();
    if (merged.conflicts) {
      throw new CliError(
        `Merged revision ${latest.revision} into ${name}, with ${merged.conflicts} place${merged.conflicts === 1 ? "" : "s"} both changed (marked <<<<<<< yours … >>>>>>> revision ${latest.revision}).\nFix: edit the marked lines in ${name}, then ${pushHint(name)}`,
      );
    }
    print({ id: p.id, file: name, revision: latest.revision, merged: true }, () => [
      `Merged revision ${latest.revision} into ${name}: your changes and theirs.`,
      `Push it: ${pushHint(name)}`,
    ]);
    return EXIT.ok;
  }
  if (changed && !p.force) {
    const what = pulled ? `${name} has changes you haven't pushed.` : `${name} is there already, and wasn't pulled from this drop.`;
    throw new CliError(
      `${what}\nFix: push them first (${pushHint(name)}), merge them with the drop's (mydrops pull ${p.id} ${name} --merge), or replace them (mydrops pull ${p.id} ${name} --force).`,
    );
  }
  writeFileSync(file, latest.text);
  record();
  print({ id: p.id, file: name, revision: latest.revision }, () => [
    `Pulled ${titleOf(latest, p.id)} (revision ${latest.revision}) to ${name}.`,
    `Edit it, then: ${pushHint(name)}`,
  ]);
  return EXIT.ok;
}

async function push(p: Extract<SyncCommand, { cmd: "push" }>, api: Api, deps: Deps, print: Print): Promise<number> {
  const names = p.files.length
    ? p.files
    : Object.entries(readState(deps.cwd).files)
        .filter(([name, rec]) => existsSync(path.join(deps.cwd, name)) && sha256Text(readFileSync(path.join(deps.cwd, name), "utf8")) !== rec.sha256)
        .map(([name]) => name);
  if (!names.length) {
    print({ pushed: [] }, () => ["Nothing to push: no pulled file in this folder changed."]);
    return EXIT.ok;
  }
  const pushed: { file: string; id: string; revision: number }[] = [];
  for (const name of names) {
    const file = path.resolve(deps.cwd, name);
    const rec = existsSync(file) ? pulledOf(file) : undefined;
    if (!rec) {
      throw new UsageError(
        `${name} wasn't pulled from MyDrops, so there's no drop to push it to.\nFix: pull the drop into it first (mydrops pull <id> ${name}), or save it as a new drop (mydrops save --text-file ${name}).`,
      );
    }
    const text = readFileSync(file, "utf8");
    if (hasConflictMarks(text)) throw new UsageError(`${name} still has merge marks (<<<<<<< yours … >>>>>>>).\nFix: edit the marked lines, keep what should stay, then push again.`);
    if (sha256Text(text) === rec.sha256) {
      print({ file: name, id: rec.id, revision: rec.revision, pushed: false }, () => [`Nothing to push: ${name} is as revision ${rec.revision}.`]);
      continue;
    }
    if (/\[hidden: /.test(text)) {
      const masks = newMasks((await fetchRaw(api, rec.id, rec.revision)).text, text);
      if (masks.length) {
        throw new UsageError(
          `${name} has ${masks.join(", ")}, which wasn't in revision ${rec.revision}. MyDrops shows a secret as a mask, and a mask can only stay as it was: pushing a new one would save the mask, not a secret.\nFix: delete it, or put back the line as revision ${rec.revision} has it.`,
        );
      }
    }
    const key = `push-${rec.id}-${rec.revision}-${sha256Text(text).slice(0, 16)}`;
    let out: { drop?: { title?: string | null }; revision: number; sha256?: string };
    try {
      out = await api.post(
        `/drops/${seg(rec.id)}/revisions`,
        {
          base_revision: rec.revision,
          ...(rec.base_sha256 ? { base_sha256: rec.base_sha256 } : {}),
          text,
          ...(p.title ? { title: p.title } : {}),
          ...(p.message ? { message: p.message } : {}),
          ...(p.allowShrink ? { allow_shrink: true } : {}),
        },
        key,
      );
    } catch (e) {
      // A long text cut to under half: say how to send it anyway, or how to start again.
      if (e instanceof ApiError && e.code === "invalid_request" && /allow_shrink/.test(String(e.fix ?? "")) && !p.json) {
        throw new UsageError(
          `${e.message}\nFix: if you meant to cut it, run mydrops push ${name} --allow-shrink${p.message ? ` -m "${p.message}"` : ""}; if not, pull the whole text again (mydrops pull ${rec.id} ${name} --force) and edit that.`,
        );
      }
      if (!(e instanceof ApiError) || e.code !== "conflict" || p.json) throw e;
      await explainConflict(api, deps, rec.id, rec.revision, name, p.message, e);
      return EXIT.error;
    }
    // The new revision's server sha256, for the next push's base_sha256 (secrets restored server-side, so it isn't ours).
    const now = out.sha256 ? { sha256: out.sha256 } : await fetchRaw(api, rec.id, out.revision);
    recordPull(file, { id: rec.id, revision: out.revision, sha256: sha256Text(text), ...(now.sha256 ? { base_sha256: now.sha256 } : {}) });
    pushed.push({ file: name, id: rec.id, revision: out.revision });
    if (!p.json) deps.out(`Pushed ${name}: ${titleOf(out.drop ?? {}, rec.id)} is at revision ${out.revision}.`);
  }
  if (p.json) deps.out(JSON.stringify({ pushed }));
  return EXIT.ok;
}

/** A push refused because the drop moved on: what changed since the pull, and the merge to run. */
async function explainConflict(api: Api, deps: Deps, id: string, base: number, name: string, message: string | undefined, e: ApiError): Promise<void> {
  const [then, now] = await Promise.all([fetchRaw(api, id, base), fetchRaw(api, id)]);
  deps.err(`mydrops: ${titleOf(now, id)} changed since you pulled it: revision ${now.revision}, by ${writerOf(now.updated_by) || "someone"}. Your push was not saved.`);
  for (const line of unifiedDiff(then.text, now.text, `revision ${base}`, `revision ${now.revision}`)) deps.err(line);
  deps.err(`Fix: mydrops pull ${id} ${name} --merge, then ${pushHint(name, message)}`);
  if (e.requestId) deps.err(`Request id: ${e.requestId}`);
}

interface HistoryEntry {
  revision: number;
  at: string;
  by: string;
  by_name: string | null;
  message: string | null;
  changed: string[];
  restored_from?: number;
}

const when = (at: string) => at.replace("T", " ").slice(0, 16);

async function log(p: Extract<SyncCommand, { cmd: "log" }>, api: Api, deps: Deps, print: Print): Promise<number> {
  const { id } = targetOf(deps, p.target);
  const body = await api.get<{ data?: HistoryEntry[]; has_more?: boolean; next_cursor?: string | null }>(`/drops/${seg(id)}/revisions`, {
    ...(p.limit !== undefined ? { limit: p.limit } : {}),
    ...(p.cursor ? { cursor: p.cursor } : {}),
  });
  print(body, () => {
    const lines = (body.data ?? []).map((r) => {
      const who = r.by === "person" ? one(r.by_name) || "you" : writerOf(r.by, r.by_name) || "an AI app";
      const what = r.changed.length ? [`[${r.changed.join(", ")}]`] : r.revision === 1 ? ["created"] : [];
      return [`r${r.revision}`, when(r.at), who, ...(r.message ? [one(r.message)] : []), ...what, ...(r.restored_from ? [`(restores r${r.restored_from})`] : [])].join("  ");
    });
    if (body.has_more && body.next_cursor) lines.push(`More: mydrops log ${p.target} --cursor ${one(body.next_cursor)}`);
    return lines;
  });
  return EXIT.ok;
}

async function diff(p: Extract<SyncCommand, { cmd: "diff" }>, api: Api, deps: Deps): Promise<number> {
  const target = targetOf(deps, p.target);
  if (p.from === undefined) {
    if (!target.file || target.revision === undefined) {
      throw new UsageError(`${p.target} isn't a pulled file. Give a revision to compare with the latest: mydrops diff ${p.target} <revision>`);
    }
    const base = await fetchRaw(api, target.id, target.revision);
    const lines = unifiedDiff(base.text, readFileSync(target.file, "utf8"), `revision ${target.revision}`, target.display!);
    for (const line of lines.length ? lines : [`No changes since revision ${target.revision}.`]) deps.out(line);
    return EXIT.ok;
  }
  const [a, b] = await Promise.all([fetchRaw(api, target.id, p.from), fetchRaw(api, target.id, p.to)]);
  const lines = unifiedDiff(a.text, b.text, `revision ${p.from}`, `revision ${b.revision}`);
  for (const line of lines.length ? lines : [`Revisions ${p.from} and ${b.revision} have the same text.`]) deps.out(line);
  return EXIT.ok;
}

async function restoreRevision(p: Extract<SyncCommand, { cmd: "revision-restore" }>, api: Api, print: Print): Promise<number> {
  const out = await api.post<{ drop?: { title?: string | null }; revision: number; restored_from: number }>(
    `/drops/${seg(p.id)}/revisions/${p.revision}/restore`,
    p.message ? { message: p.message } : {},
  );
  print(out, () => [
    `Restored revision ${out.restored_from} of ${titleOf(out.drop ?? {}, p.id)} as revision ${out.revision}. Nothing was lost: mydrops log ${p.id} lists every revision.`,
  ]);
  return EXIT.ok;
}

type Print = (body: unknown, lines: () => string[]) => void;

export function runSyncCommand(p: SyncCommand, api: Api, deps: Deps, print: Print): Promise<number> {
  switch (p.cmd) {
    case "pull":
      return pull(p, api, deps, print);
    case "push":
      return push(p, api, deps, print);
    case "log":
      return log(p, api, deps, print);
    case "diff":
      return diff(p, api, deps);
    case "revision-restore":
      return restoreRevision(p, api, print);
  }
}
