import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ApiError, apiBase, createApi, mcpUrl, siteOf } from "../../src/api.ts";
import { GOOD_KEY, fakeFetch, json } from "./fake.ts";

const keyApi = (f: typeof fetch) => createApi({ base: "https://mydrops.io/api/v1", credentials: { kind: "key", apiKey: GOOD_KEY, source: "test" }, version: "9.9.9", fetch: f, newKey: () => "fixed-key-1" });

describe("apiBase", () => {
  it("defaults to https://mydrops.io/api/v1 and reads MYDROPS_API_URL", () => {
    assert.equal(apiBase({}), "https://mydrops.io/api/v1");
    assert.equal(apiBase({ MYDROPS_API_URL: "http://localhost:3000/api/v1/" }), "http://localhost:3000/api/v1");
    assert.equal(siteOf("http://localhost:3000/api/v1"), "http://localhost:3000");
    assert.equal(mcpUrl("https://mydrops.io/api/v1"), "https://mydrops.io/mcp");
    assert.throws(() => apiBase({ MYDROPS_API_URL: "not a url" }), /not a URL/);
  });
});

describe("createApi", () => {
  it("names itself, sends the key as a bearer token, and no Idempotency-Key on a read", async () => {
    const { f, seen } = fakeFetch([(s) => (s.path === "/search" ? json(200, { results: [], mode: "keyword" }) : undefined)]);
    await keyApi(f).get("/search", { q: "a b", limit: 5, tag: undefined });
    const s = seen[0]!;
    assert.equal(s.url, "https://mydrops.io/api/v1/search?q=a+b&limit=5");
    assert.equal(s.headers.Authorization, `Bearer ${GOOD_KEY}`);
    assert.equal(s.headers["User-Agent"], "mydrops-cli/9.9.9 (+https://github.com/mydrops-io/cli)");
    assert.equal(s.headers["X-MyDrops-Client"], "cli");
    assert.equal(s.headers["Idempotency-Key"], undefined);
  });

  it("sends an Idempotency-Key and JSON on every write, or the one it is given", async () => {
    const { f, seen } = fakeFetch([(s) => json(200, { ok: s.method })]);
    const api = keyApi(f);
    await api.post("/drops", { url: "https://x.test" });
    await api.post("/drops", { url: "https://x.test" }, "my-retry-key");
    await api.patch("/projects/p1", { name: "n" });
    await api.del("/projects/p1");
    assert.deepEqual(seen.map((s) => s.headers["Idempotency-Key"]), ["fixed-key-1", "my-retry-key", "fixed-key-1", "fixed-key-1"]);
    assert.equal(seen[0]!.headers["Content-Type"], "application/json");
    assert.equal(seen[0]!.body, '{"url":"https://x.test"}');
  });

  it("answers null for a 204", async () => {
    const { f } = fakeFetch([() => json(204, null)]);
    assert.equal(await keyApi(f).del("/projects/p1"), null);
  });

  it("turns an error answer into an ApiError with the API's fields", async () => {
    const body = { error: { code: "limit_reached", message: "Used 1,000 drops.", retryable: false, request_id: "req_1", limit: { meter: "drops", upgrade: { plan: "starter", path: "/app?settings=billing" } } } };
    const { f } = fakeFetch([() => json(402, body)]);
    await assert.rejects(keyApi(f).post("/drops", { url: "https://x.test" }), (e: unknown) => {
      assert.ok(e instanceof ApiError);
      assert.equal(e.status, 402);
      assert.equal(e.code, "limit_reached");
      assert.equal(e.message, "Used 1,000 drops.");
      assert.equal(e.requestId, "req_1");
      assert.equal(e.limit?.upgrade?.path, "/app?settings=billing");
      assert.deepEqual(e.body, body);
      return true;
    });
  });

  it("reads a non-JSON error and a network failure plainly", async () => {
    const html: typeof fetch = async () => new Response("<html>", { status: 502, headers: { "x-request-id": "req_h", "retry-after": "3" } });
    await assert.rejects(keyApi(html).get("/me"), (e: unknown) => e instanceof ApiError && e.code === "http_502" && e.retryable && e.requestId === "req_h" && e.retryAfter === "3");
    const down: typeof fetch = async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { message: "ENOTFOUND mydrops.io" } });
    };
    await assert.rejects(keyApi(down).get("/me"), (e: unknown) => e instanceof ApiError && e.status === 0 && /ENOTFOUND/.test(e.message));
  });

  it("refreshes a browser sign-in once on a 401, saves the new pair and retries the same write", async () => {
    const saved: unknown[] = [];
    const { f, seen } = fakeFetch([
      (s) => (s.path.endsWith("/oauth2/token") ? json(200, { access_token: "at2", refresh_token: "rt2" }) : undefined),
      (s) => (s.path === "/drops" ? (s.headers.Authorization === "Bearer old" ? json(401, { error: { code: "unauthorized", message: "expired" } }) : json(201, { created: true })) : undefined),
    ]);
    const api = createApi({
      base: "https://mydrops.io/api/v1",
      credentials: { kind: "token", accessToken: "old", refreshToken: "rt1", clientId: "cid", tokenEndpoint: "https://mydrops.io/api/auth/oauth2/token", source: "t" },
      version: "1",
      fetch: f,
      newKey: () => "k-00000001",
      onRefresh: (t) => saved.push(t),
    });
    assert.deepEqual(await api.post("/drops", { url: "https://x.test" }), { created: true });
    const writes = seen.filter((s) => s.path === "/drops");
    assert.deepEqual(writes.map((s) => s.headers.Authorization), ["Bearer old", "Bearer at2"]);
    assert.deepEqual(writes.map((s) => s.headers["Idempotency-Key"]), ["k-00000001", "k-00000001"]);
    const form = new URLSearchParams(seen.find((s) => s.path.endsWith("/token"))!.body!);
    assert.deepEqual([form.get("grant_type"), form.get("refresh_token"), form.get("client_id"), form.get("resource")], ["refresh_token", "rt1", "cid", "https://mydrops.io/api/v1"]);
    assert.deepEqual(saved, [{ accessToken: "at2", refreshToken: "rt2", tokenEndpoint: "https://mydrops.io/api/auth/oauth2/token" }]);
  });

  it("gives a 401 ApiError when the refresh is refused, and does not refresh twice", async () => {
    let tokenCalls = 0;
    const { f } = fakeFetch([
      (s) => (s.path.endsWith("/oauth2/token") ? (tokenCalls++, json(400, { error: "invalid_grant" })) : undefined),
      (s) => (s.path.startsWith("/.well-known") ? undefined : json(401, { error: { code: "unauthorized", message: "expired" } })),
    ]);
    const api = createApi({ base: "https://mydrops.io/api/v1", credentials: { kind: "token", accessToken: "old", refreshToken: "rt1", clientId: null, tokenEndpoint: null, source: "t" }, version: "1", fetch: f });
    await assert.rejects(api.get("/me"), (e: unknown) => e instanceof ApiError && e.status === 401 && /mydrops login/.test(e.message));
    assert.equal(tokenCalls, 1);
  });
});
