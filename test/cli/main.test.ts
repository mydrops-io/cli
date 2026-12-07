import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { COMMANDS } from "../../src/args.ts";
import { main } from "../../src/cli.ts";
import { readConfig, saveConfig } from "../../src/config.ts";
import { EXIT } from "../../src/deps.ts";
import { VERSION } from "../../src/version.ts";
import { ROOT } from "../fixture-path.ts";
import { GOOD_KEY, ME, fakeDeps } from "./fake.ts";

describe("main", () => {
  it("prints help with every command, and calls nothing", async () => {
    const { d, out, seen } = fakeDeps();
    assert.equal(await main([], d), EXIT.ok);
    const text = out.join("\n");
    for (const c of COMMANDS) assert.ok(text.includes(`  ${c.name} `), c.name);
    assert.match(text, /npx -y mydrops@latest init/);
    assert.equal(seen.length, 0);
  });

  it("prints a command's own help with its options and examples", async () => {
    const { d, out } = fakeDeps();
    assert.equal(await main(["save", "--help"], d), EXIT.ok);
    const text = out.join("\n");
    assert.match(text, /Usage: mydrops save/);
    assert.match(text, /--idempotency-key <key>/);
    assert.match(text, /--json prints the API's JSON/);
    assert.match(text, /mydrops save --file deck\.pdf/);
  });

  it("help no longer offers Archive (removed 2026-12-07)", async () => {
    for (const name of ["search", "ls", "update", "categories"]) {
      const { d, out } = fakeDeps();
      await main([name, "--help"], d);
      assert.doesNotMatch(out.join("\n"), /archiv/i, name);
    }
  });

  it("help offers --color on search, ls and update", async () => {
    for (const name of ["search", "ls", "update"]) {
      const { d, out } = fakeDeps();
      await main([name, "--help"], d);
      assert.match(out.join("\n"), /--color <name>/, name);
    }
  });

  it("prints the package's version, kept equal to package.json", async () => {
    const { d, out } = fakeDeps();
    await main(["--version"], d);
    assert.equal(out[0], VERSION);
    assert.equal(VERSION, JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")).version);
  });

  it("exits 2 on a bad command", async () => {
    const { d, err } = fakeDeps();
    assert.equal(await main(["nope"], d), EXIT.usage);
    assert.match(err[0]!, /mydrops --help/);
  });
});

describe("whoami", () => {
  it("without credentials exits 1 and says how to sign in", async () => {
    const { d, err, out } = fakeDeps();
    assert.equal(await main(["whoami"], d), EXIT.error);
    assert.match(err.join("\n"), /not signed in/);
    assert.match(err.join("\n"), /mydrops login/);
    assert.deepEqual(out, []);
  });

  it("--json without credentials prints signed_in false and exits 1", async () => {
    const { d, out } = fakeDeps();
    assert.equal(await main(["whoami", "--json"], d), EXIT.error);
    assert.deepEqual(out, ['{"signed_in":false}']);
  });

  it("shows who, which workspace, and where the key comes from, never the whole key", async () => {
    const { d, out } = fakeDeps({ env: { MYDROPS_API_KEY: GOOD_KEY } });
    assert.equal(await main(["whoami"], d), EXIT.ok);
    const text = out.join("\n");
    assert.match(text, /Signed in as Ada \(ada@localhost\), in the workspace "Ada's library" \(owner\)\./);
    assert.match(text, /mdk_…1234 from MYDROPS_API_KEY/);
    assert.ok(!text.includes(GOOD_KEY));
  });

  it("--json prints GET /me as it is", async () => {
    const { d, out } = fakeDeps({ env: { MYDROPS_API_KEY: GOOD_KEY } });
    assert.equal(await main(["whoami", "--json"], d), EXIT.ok);
    assert.deepEqual(JSON.parse(out[0]!), ME);
  });

  it("on a saved browser sign-in, refreshes the token once when it has expired and saves the new pair", async () => {
    const { d, out } = fakeDeps();
    saveConfig(d.home, { accessToken: "old", refreshToken: "rt0", clientId: "cid", site: "https://mydrops.io", tokenEndpoint: "https://mydrops.io/api/auth/oauth2/token" });
    assert.equal(await main(["whoami"], d), EXIT.ok);
    assert.deepEqual([readConfig(d.home).accessToken, readConfig(d.home).refreshToken], ["at1", "rt1"]);
    assert.match(out.join("\n"), /browser sign-in/);
  });

  it("a sign-in that can no longer refresh says to sign in again", async () => {
    const { d, err } = fakeDeps({ routes: [(s) => (s.path.endsWith("/oauth2/token") ? new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }) : undefined)] });
    saveConfig(d.home, { accessToken: "old", refreshToken: "rt0", tokenEndpoint: "https://mydrops.io/api/auth/oauth2/token" });
    assert.equal(await main(["whoami"], d), EXIT.error);
    assert.match(err.join("\n"), /mydrops login/);
  });
});

describe("login and logout", () => {
  it("login signs in with the browser and replaces a saved key", async () => {
    const { d, opened } = fakeDeps();
    saveConfig(d.home, { apiKey: GOOD_KEY });
    assert.equal(await main(["login"], d), EXIT.ok);
    assert.equal(opened.length, 1);
    const c = readConfig(d.home);
    assert.equal(c.apiKey, undefined);
    assert.equal(c.accessToken, "at1");
  });

  it("login --key reads the key hidden and replaces a saved sign-in", async () => {
    const { d, asked } = fakeDeps({ answers: [GOOD_KEY] });
    saveConfig(d.home, { accessToken: "at1", refreshToken: "rt1" });
    assert.equal(await main(["login", "--key"], d), EXIT.ok);
    assert.equal(asked[0]?.hidden, true);
    const c = readConfig(d.home);
    assert.deepEqual([c.apiKey, c.accessToken, c.refreshToken], [GOOD_KEY, undefined, undefined]);
  });

  it("login notes that MYDROPS_API_KEY comes first", async () => {
    const { d, out } = fakeDeps({ env: { MYDROPS_API_KEY: GOOD_KEY } });
    await main(["login"], d);
    assert.match(out[0]!, /MYDROPS_API_KEY is set/);
  });

  it("logout revokes the refresh token and removes the saved credentials", async () => {
    const { d, out, seen } = fakeDeps();
    saveConfig(d.home, { accessToken: "at1", refreshToken: "rt1", clientId: "cid", revocationEndpoint: "https://mydrops.io/api/auth/oauth2/revoke" });
    assert.equal(await main(["logout"], d), EXIT.ok);
    assert.equal(new URLSearchParams(seen[0]!.body!).get("token"), "rt1");
    const c = readConfig(d.home);
    assert.deepEqual([c.accessToken, c.refreshToken, c.clientId], [undefined, undefined, "cid"]);
    assert.match(out[0]!, /Signed out/);
  });

  it("logout with nothing saved says so", async () => {
    const { d, out } = fakeDeps();
    assert.equal(await main(["logout"], d), EXIT.ok);
    assert.match(out[0]!, /no saved sign-in/);
  });
});
