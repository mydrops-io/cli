import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";

import { SCOPES, authorizeUrl, discover, exchangeCode, pkce, registerClient, revokeToken, signInWithBrowser, startLoopback } from "../../src/auth.ts";
import { fakeFetch, fakeLoopback, json } from "./fake.ts";

const SITE = "https://mydrops.io";

describe("discovery and registration", () => {
  it("reads the endpoints from the discovery document", async () => {
    const { f, seen } = fakeFetch();
    const d = await discover(SITE, f);
    assert.equal(seen[0]!.url, "https://mydrops.io/.well-known/oauth-authorization-server");
    assert.deepEqual(d, {
      authorizationEndpoint: "https://mydrops.io/api/auth/oauth2/authorize",
      tokenEndpoint: "https://mydrops.io/api/auth/oauth2/token",
      registrationEndpoint: "https://mydrops.io/api/auth/oauth2/register",
      revocationEndpoint: "https://mydrops.io/api/auth/oauth2/revoke",
    });
    await assert.rejects(discover(SITE, async () => json(404, {})), /not available/);
  });

  it("registers as a native public client with the loopback redirect", async () => {
    const { f, seen } = fakeFetch();
    assert.equal(await registerClient("https://mydrops.io/api/auth/oauth2/register", "http://127.0.0.1:5555/callback", "0.1.0", f), "cid-new");
    const body = JSON.parse(seen[0]!.body!);
    assert.equal(body.token_endpoint_auth_method, "none");
    assert.deepEqual(body.redirect_uris, ["http://127.0.0.1:5555/callback"]);
    assert.deepEqual(body.grant_types, ["authorization_code", "refresh_token"]);
    assert.equal(body.scope, SCOPES);
    assert.equal(body.client_name, "MyDrops CLI");
  });
});

describe("PKCE and the consent link", () => {
  it("makes an S256 challenge of a 43-character verifier", () => {
    const { verifier, challenge } = pkce();
    assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(challenge, createHash("sha256").update(verifier).digest("base64url"));
  });

  it("asks for read, write and offline access on the API resource, with state and the challenge", () => {
    const u = new URL(authorizeUrl("https://mydrops.io/api/auth/oauth2/authorize", { clientId: "cid", redirectUri: "http://127.0.0.1:5555/callback", state: "st", challenge: "ch", resource: "https://mydrops.io/api/v1" }));
    const q = Object.fromEntries(u.searchParams);
    assert.deepEqual(q, {
      response_type: "code",
      client_id: "cid",
      redirect_uri: "http://127.0.0.1:5555/callback",
      scope: "mydrops:read mydrops:write offline_access",
      state: "st",
      code_challenge: "ch",
      code_challenge_method: "S256",
      resource: "https://mydrops.io/api/v1",
    });
    assert.ok(!u.search.includes("+"), "spaces are %20");
  });
});

describe("the token endpoint", () => {
  it("exchanges the code with the verifier and the same redirect", async () => {
    const { f, seen } = fakeFetch();
    const t = await exchangeCode("https://mydrops.io/api/auth/oauth2/token", { code: "c1", verifier: "v1", clientId: "cid", redirectUri: "http://127.0.0.1:5555/callback", resource: "https://mydrops.io/api/v1" }, f);
    assert.deepEqual(t, { accessToken: "at1", refreshToken: "rt1" });
    const form = Object.fromEntries(new URLSearchParams(seen[0]!.body!));
    assert.deepEqual(form, { grant_type: "authorization_code", code: "c1", redirect_uri: "http://127.0.0.1:5555/callback", client_id: "cid", code_verifier: "v1", resource: "https://mydrops.io/api/v1" });
  });

  it("names the refusal", async () => {
    const f: typeof fetch = async () => json(400, { error: "invalid_grant", error_description: "code expired" });
    await assert.rejects(exchangeCode("https://x/token", { code: "c", verifier: "v", clientId: "c", redirectUri: "r", resource: "s" }, f), /invalid_grant: code expired/);
  });

  it("revokes best effort, never throwing", async () => {
    const { f, seen } = fakeFetch();
    assert.equal(await revokeToken("https://mydrops.io/api/auth/oauth2/revoke", "rt1", "cid", f), true);
    assert.equal(new URLSearchParams(seen[0]!.body!).get("token"), "rt1");
    assert.equal(await revokeToken("https://x", "t", null, async () => { throw new Error("down"); }), false);
  });
});

describe("signInWithBrowser", () => {
  it("registers, opens the consent page, takes the code and returns the tokens", async () => {
    const { f, seen } = fakeFetch();
    const lb = fakeLoopback("code-9");
    const opened: string[] = [];
    const out: string[] = [];
    const r = await signInWithBrowser({ site: SITE, resource: `${SITE}/api/v1`, version: "0.1.0", fetch: f, open: (u) => opened.push(u), out: (l) => out.push(l), loopback: lb.loopback, clientId: null, timeoutMs: 1000 });
    assert.deepEqual(r, { accessToken: "at1", refreshToken: "rt1", clientId: "cid-new", tokenEndpoint: `${SITE}/api/auth/oauth2/token`, revocationEndpoint: `${SITE}/api/auth/oauth2/revoke` });
    const q = new URL(opened[0]!).searchParams;
    assert.equal(q.get("state"), lb.state.asked);
    assert.equal(q.get("redirect_uri"), "http://127.0.0.1:49152/callback");
    assert.ok(out.includes(opened[0]!), "the link is printed too");
    assert.equal(new URLSearchParams(seen.find((s) => s.path.endsWith("/token"))!.body!).get("code"), "code-9");
    assert.ok(lb.state.closed);
  });

  it("reuses a client it registered before, and closes the listener when the browser says no", async () => {
    const { f, seen } = fakeFetch();
    const lb = fakeLoopback("x", { fail: "MyDrops was not connected (access_denied)." });
    await assert.rejects(signInWithBrowser({ site: SITE, resource: `${SITE}/api/v1`, version: "0.1.0", fetch: f, open: () => {}, out: () => {}, loopback: lb.loopback, clientId: "cid-old", timeoutMs: 1000 }), /access_denied/);
    assert.ok(!seen.some((s) => s.path.endsWith("/register")));
    assert.ok(lb.state.closed);
  });
});

describe("startLoopback (on 127.0.0.1, nothing leaves the machine)", () => {
  it("answers the code for the right state, and ignores a callback with another state", async () => {
    const lb = await startLoopback();
    try {
      assert.match(lb.redirectUri, /^http:\/\/127\.0\.0\.1:\d+\/callback$/);
      const waiting = lb.waitForCode("good-state", 5000);
      const wrong = await fetch(`${lb.redirectUri}?code=evil&state=other`);
      assert.equal(wrong.status, 400);
      const right = await fetch(`${lb.redirectUri}?code=c-1&state=good-state`);
      assert.equal(right.status, 200);
      assert.match(await right.text(), /Signed in to MyDrops/);
      assert.equal(await waiting, "c-1");
    } finally {
      lb.close();
    }
  });

  it("rejects on a refusal and on time-out", async () => {
    const lb = await startLoopback();
    try {
      const refused = lb.waitForCode("s1", 5000).then(
        () => null,
        (e: Error) => e,
      );
      await fetch(`${lb.redirectUri}?error=access_denied&state=s1`);
      assert.match(String((await refused)?.message), /access_denied/);
      await assert.rejects(lb.waitForCode("s2", 30), /No answer from the browser/);
    } finally {
      lb.close();
    }
  });
});
