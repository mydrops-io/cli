// The commands for the tools the CLI gained with the tool contract: related, colors, views, and
// ls's --unread and --changed-since. Each against the fake API: the request it makes and what it
// prints.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { main } from "../../src/cli.ts";
import { EXIT } from "../../src/deps.ts";
import { CARD, GOOD_KEY, fakeDeps, json } from "./fake.ts";
import type { Route } from "./fake.ts";

const signedIn = (routes: Route[] = []) => fakeDeps({ env: { MYDROPS_API_KEY: GOOD_KEY }, routes });
const at = (method: string, p: string, res: () => Response): Route => (s) => (s.method === method && s.path === p ? res() : undefined);
const query = (url: string) => Object.fromEntries(new URL(url).searchParams);

describe("related", () => {
  it("asks for the drop's nearest drops and prints them nearest first, each with its score", async () => {
    const { d, out, seen } = signedIn([at("GET", "/drops/d1/related", () => json(200, { data: [{ ...CARD, id: "d2", title: "A near one", score: 0.82 }], has_more: false, next_cursor: null }))]);
    assert.equal(await main(["related", "d1", "--limit", "3"], d), EXIT.ok);
    assert.deepEqual(query(seen[0]!.url), { limit: "3" });
    assert.equal(out[0], "A near one  (0.82)");
  });

  it("says when MyDrops hasn't read the drop yet, and what to run instead", async () => {
    const { d, out } = signedIn([at("GET", "/drops/d1/related", () => json(200, { data: [], has_more: false, next_cursor: null, reason: "not_indexed" }))]);
    assert.equal(await main(["related", "d1"], d), EXIT.ok);
    assert.match(out.join("\n"), /hasn't read this drop yet.*mydrops search/s);
  });

  it("takes one id", async () => {
    const { d, err } = signedIn();
    assert.equal(await main(["related"], d), EXIT.usage);
    assert.match(err.join("\n"), /related takes one drop id/);
  });
});

describe("ls: what's new, and unread", () => {
  it("sends --changed-since and --unread, and prints the time to pass next", async () => {
    const { d, out, seen } = signedIn([
      at("GET", "/drops", () => json(200, { data: [CARD], has_more: false, next_cursor: null, changed_until: "2026-12-09T10:00:00.000Z" })),
    ]);
    assert.equal(await main(["ls", "--changed-since", "2026-12-08T09:00:00Z", "--unread"], d), EXIT.ok);
    assert.deepEqual(query(seen[0]!.url), { changed_since: "2026-12-08T09:00:00Z", unread: "true" });
    assert.equal(out.at(-1), "Next time: mydrops ls --changed-since 2026-12-09T10:00:00.000Z");
  });

  it("refuses a --changed-since that is no day or time, before calling MyDrops", async () => {
    const { d, err, seen } = signedIn();
    assert.equal(await main(["ls", "--changed-since", "yesterday"], d), EXIT.usage);
    assert.match(err.join("\n"), /--changed-since takes a day as YYYY-MM-DD, or a time/);
    assert.equal(seen.length, 0);
  });

  it("search takes --read as the opposite of --unread", async () => {
    const { d, seen } = signedIn([at("GET", "/search", () => json(200, { results: [], mode: "keyword" }))]);
    assert.equal(await main(["search", "x", "--read"], d), EXIT.ok);
    assert.equal(query(seen[0]!.url).unread, "false");
  });
});

describe("colors", () => {
  it("lists the presets and the library's own, with how many drops wear each", async () => {
    const colors = [
      { id: "red", name: "Red", hex: null, preset: true, count: 2 },
      { id: "c1", name: "Client work", hex: "#3366ff", preset: false, count: 0 },
    ];
    const { d, out } = signedIn([at("GET", "/colors", () => json(200, { data: colors, has_more: false, next_cursor: null }))]);
    assert.equal(await main(["colors"], d), EXIT.ok);
    assert.deepEqual(out, ["red  Red  2 drops", "c1  Client work  #3366ff  0 drops"]);
  });

  it("creates one with POST /colors", async () => {
    const { d, out, seen } = signedIn([at("POST", "/colors", () => json(201, { id: "c1", name: "Client work", hex: "#3366ff", preset: false, count: 0 }))]);
    assert.equal(await main(["colors", "create", "Client", "work", "--hex", "#3366ff"], d), EXIT.ok);
    assert.deepEqual(JSON.parse(String(seen[0]!.body)), { name: "Client work", hex: "#3366ff" });
    assert.equal(out[0], "Created the color c1  Client work  #3366ff  0 drops");
  });

  it("refuses a hex that is not #rrggbb, saying the form", async () => {
    const { d, err } = signedIn();
    assert.equal(await main(["colors", "create", "Mint", "--hex", "green"], d), EXIT.usage);
    assert.match(err.join("\n"), /--hex takes a color as #rrggbb/);
  });
});

describe("views", () => {
  it("lists each saved view with the ls flags that open it", async () => {
    const views = [{ id: "v1", name: "Design to read", list_drops: { category: "design", unread: true, color: ["red", "blue"] }, search: null, exact: true }];
    const { d, out } = signedIn([at("GET", "/views", () => json(200, { data: views, has_more: false, next_cursor: null }))]);
    assert.equal(await main(["views"], d), EXIT.ok);
    assert.deepEqual(out, ["Design to read", "  mydrops ls --category design --unread --color red --color blue"]);
  });
});

describe("the Trash", () => {
  it("names no number of days, only how to bring drops back", async () => {
    const { d, out } = signedIn([at("POST", "/drops/bulk-delete", () => json(200, { trashed: ["d1"] }))]);
    assert.equal(await main(["trash", "d1"], d), EXIT.ok);
    assert.doesNotMatch(out.join("\n"), /\d+ days/);
    assert.match(out.join("\n"), /mydrops restore d1/);
  });
});

describe("--json errors", () => {
  it("carry a fix when MyDrops can't be reached", async () => {
    const down: Route = () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { message: "getaddrinfo ENOTFOUND" } });
    };
    const { d, out } = signedIn([down]);
    assert.equal(await main(["library", "--json"], d), EXIT.error);
    const body = JSON.parse(out[0]!) as { error: { code: string; fix?: string } };
    assert.equal(body.error.code, "network");
    assert.match(body.error.fix ?? "", /connection/);
  });
});

describe("search relevance", () => {
  it("shows each result's score and the words it matched, and the hint", async () => {
    const body = {
      results: [{ id: "d1", title: "Pricing page teardown", url: "https://mydrops.io/app?drop=d1", snippet: "", categories: [], projects: [], where: "title", score: 0.82, matched: ["pricing"] }],
      mode: "hybrid",
      relevant: true,
      missed: ["stripe"],
      hint: 'No result holds "stripe": these match the rest of the query.',
    };
    const { d, out } = signedIn([at("GET", "/search", () => json(200, body))]);
    assert.equal(await main(["search", "pricing", "stripe"], d), EXIT.ok);
    assert.equal(out[0], "Pricing page teardown  (score 0.82, matched: pricing)");
    assert.ok(out.includes('No result holds "stripe": these match the rest of the query.'), out.join("\n"));
  });

  it("says plainly when nothing in the library answers", async () => {
    const body = { results: [], mode: "hybrid", relevant: false, missed: ["quokka"], hint: null };
    const { d, out } = signedIn([at("GET", "/search", () => json(200, body))]);
    assert.equal(await main(["search", "quokka"], d), EXIT.ok);
    assert.equal(out[0], 'Nothing in your library answers "quokka".');
  });
});

describe("an unknown option", () => {
  it("names the options it may have meant, not Node's parser text", async () => {
    const { d, err } = signedIn();
    assert.equal(await main(["ls", "--since", "2026-12-01"], d), EXIT.usage);
    const said = err.join("\n");
    assert.match(said, /^Unknown option --since for ls\. Did you mean --after \(saved on or after\) or --changed-since \(saved or changed since\)\?/);
    assert.doesNotMatch(said, /positional argument/);
  });

  it("points at --help when nothing is close", async () => {
    const { d, err } = signedIn();
    assert.equal(await main(["ls", "--wibble"], d), EXIT.usage);
    assert.match(err.join("\n"), /^Unknown option --wibble for ls\. See mydrops ls --help\./);
  });
});

describe("ls --url and save --if-exists", () => {
  it("ls --url asks for the drop that holds a link", async () => {
    const { d, seen } = signedIn([at("GET", "/drops", () => json(200, { data: [CARD], has_more: false, next_cursor: null }))]);
    assert.equal(await main(["ls", "--url", "https://example.test/post?utm_source=x"], d), EXIT.ok);
    assert.deepEqual(query(seen[0]!.url), { url: "https://example.test/post?utm_source=x" });
  });

  it("save --if-exists sends what to do with a link the library has, and refuses another word", async () => {
    const { d, seen } = signedIn([at("POST", "/drops", () => json(200, { drop: CARD, created: false, filed: {} }))]);
    assert.equal(await main(["save", "https://example.test/post", "--if-exists", "new", "--note", "Second look"], d), EXIT.ok);
    assert.equal((JSON.parse(seen[0]!.body!) as { if_exists?: string }).if_exists, "new");
    const bad = signedIn();
    assert.equal(await main(["save", "https://example.test/post", "--if-exists", "replace"], bad.d), EXIT.usage);
    assert.match(bad.err.join("\n"), /--if-exists takes return, update or new/);
  });
});

describe("digest, ls --group-by and related relevance", () => {
  const theme = (label: string, count: number, titles: string[]) => ({
    key: `category:${label.toLowerCase()}`,
    label,
    count,
    drops: titles.map((title, i) => ({ ...CARD, id: `${label}${i}`, title })),
    list_drops: { category: label.toLowerCase(), saved_after: "2026-12-03" },
  });

  it("digest prints each theme with its count, its newest titles and the ls that lists it all", async () => {
    const body = { from: "2026-12-03T00:00:00.000Z", to: "2026-12-10T00:00:00.000Z", total: 7, unread: 3, themes: [theme("Design", 5, ["Linear's sidebar", "Arc's tabs"]), theme("Pricing", 2, ["Stripe's table"])], truncated: false };
    const { d, out, seen } = signedIn([at("GET", "/digest", () => json(200, body))]);
    assert.equal(await main(["digest", "--period", "week", "--per-group", "2"], d), EXIT.ok);
    assert.deepEqual(query(seen[0]!.url), { period: "week", per_group: "2" });
    assert.deepEqual(out, [
      "7 drops saved from 03/12/2026 to 10/12/2026, 3 unread.",
      "Design (5)",
      "  Linear's sidebar",
      "  Arc's tabs",
      "  All of them: mydrops ls --category design --after 2026-12-03",
      "Pricing (2)",
      "  Stripe's table",
      "  All of them: mydrops ls --category pricing --after 2026-12-03",
    ]);
  });

  it("digest refuses a period it doesn't know", async () => {
    const { d, err } = signedIn();
    assert.equal(await main(["digest", "--period", "year"], d), EXIT.usage);
    assert.match(err.join("\n"), /--period takes day, week or month/);
  });

  it("ls --group-by sends the grouping and prints the groups", async () => {
    const body = { data: [], has_more: false, next_cursor: null, groups: [theme("Design", 5, ["Linear's sidebar"])], total: 5, truncated: false };
    const { d, out, seen } = signedIn([at("GET", "/drops", () => json(200, body))]);
    assert.equal(await main(["ls", "--group-by", "topic", "--per-group", "1"], d), EXIT.ok);
    assert.deepEqual(query(seen[0]!.url), { group_by: "topic", per_group: "1" });
    assert.deepEqual(out.slice(0, 3), ["Design (5)", "  Linear's sidebar", "  All of them: mydrops ls --category design --after 2026-12-03"]);
  });

  it("related shows each drop's relevance, and the hint when nothing is close", async () => {
    const near = signedIn([at("GET", "/drops/d1/related", () => json(200, { data: [{ ...CARD, id: "d2", title: "A near one", score: 0.82, relevance: 0.71 }], has_more: false, next_cursor: null, relevant: true, hint: null }))]);
    assert.equal(await main(["related", "d1"], near.d), EXIT.ok);
    assert.equal(near.out[0], "A near one  (relevance 0.71)");
    const far = signedIn([at("GET", "/drops/d1/related", () => json(200, { data: [], has_more: false, next_cursor: null, relevant: false, hint: "No drop is close enough to this one to call related. Search by its words instead." }))]);
    assert.equal(await main(["related", "d1"], far.d), EXIT.ok);
    assert.equal(far.out[0], "No drop is close enough to this one to call related. Search by its words instead.");
  });
});

