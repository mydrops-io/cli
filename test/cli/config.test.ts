import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { NO_CREDENTIALS, configPath, credentialsFrom, maskKey, readConfig, saveConfig } from "../../src/config.ts";
import { temp } from "./fake.ts";

describe("config", () => {
  it("lives in ~/.mydrops/config.json, outside any project", () => {
    assert.equal(configPath("/h"), path.join("/h", ".mydrops", "config.json"));
  });

  it("saves and reads back, readable by the owner only where the OS allows it", () => {
    const h = temp("md-home-");
    saveConfig(h, { apiKey: "mdk_test_notarealkey6789" });
    assert.equal(readConfig(h).apiKey, "mdk_test_notarealkey6789");
    if (process.platform !== "win32") assert.equal(statSync(configPath(h)).mode & 0o777, 0o600);
  });

  it("keeps fields it was not given, and removes the credentials on sign-out", () => {
    const h = temp("md-home-");
    saveConfig(h, { accessToken: "at", refreshToken: "rt", clientId: "cid" });
    saveConfig(h, { installed: ["claude-code"] });
    saveConfig(h, NO_CREDENTIALS);
    const c = readConfig(h);
    assert.equal(c.accessToken, undefined);
    assert.equal(c.refreshToken, undefined);
    assert.equal(c.clientId, "cid");
    assert.deepEqual(c.installed, ["claude-code"]);
  });

  it("reads an absent or broken file as empty, and leaves no temporary file", () => {
    const h = temp("md-home-");
    assert.deepEqual(readConfig(h), {});
    mkdirSync(path.dirname(configPath(h)), { recursive: true });
    writeFileSync(configPath(h), "{not json");
    assert.deepEqual(readConfig(h), {});
    saveConfig(h, { apiKey: "mdk_a" });
    assert.ok(!existsSync(configPath(h) + ".tmp"));
    assert.ok(readFileSync(configPath(h), "utf8").endsWith("\n"));
  });
});

describe("credentialsFrom", () => {
  it("prefers MYDROPS_API_KEY, then the saved key, then a saved browser sign-in", () => {
    assert.deepEqual(credentialsFrom({ MYDROPS_API_KEY: " mdk_env " }, { apiKey: "mdk_file" }), { kind: "key", apiKey: "mdk_env", source: "MYDROPS_API_KEY" });
    assert.deepEqual(credentialsFrom({}, { apiKey: "mdk_file", accessToken: "at" }), { kind: "key", apiKey: "mdk_file", source: "~/.mydrops/config.json" });
    assert.deepEqual(credentialsFrom({}, { accessToken: "at", refreshToken: "rt", clientId: "cid", tokenEndpoint: "https://x/t" }), {
      kind: "token",
      accessToken: "at",
      refreshToken: "rt",
      clientId: "cid",
      tokenEndpoint: "https://x/t",
      source: "~/.mydrops/config.json",
    });
    assert.equal(credentialsFrom({}, {}), null);
  });
});

describe("maskKey", () => {
  it("shows mdk_ and the last four only, as MyDrops does", () => {
    assert.equal(maskKey("mdk_test_notarealkey6789"), "mdk_…6789");
    assert.equal(maskKey("short"), "…");
  });
});
