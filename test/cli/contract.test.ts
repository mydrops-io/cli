// The MyDrops tool contract (test/fixtures/tools.contract.json, a copy of the file the MyDrops
// codebase makes from the hosted MCP server's source, which mydrops-mcp serves as its tools/list):
// every tool has a command here, every input a flag or an argument, and every error a "Fix:" line.
// When the hosted tools change, the refreshed copy fails here until the CLI catches up.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { ApiError } from "../../src/api.ts";
import { commandSpec } from "../../src/args.ts";
import { errorLines } from "../../src/cli.ts";
import { TOOL_COMMANDS } from "../../src/tools.ts";
import type { InputForm } from "../../src/tools.ts";
import { ROOT } from "../fixture-path.ts";

interface Contract {
  tools: { name: string; inputSchema: { properties?: Record<string, unknown> } }[];
  errors: Record<string, { status: number; fix: string }>;
}
const contract = JSON.parse(readFileSync(path.join(ROOT, "test/fixtures/tools.contract.json"), "utf8")) as Contract;

describe("the tool contract", () => {
  it("has a command for every tool, and none for a tool it doesn't have", () => {
    assert.deepEqual(Object.keys(TOOL_COMMANDS).sort(), contract.tools.map((t) => t.name).sort());
  });

  for (const tool of contract.tools) {
    describe(tool.name, () => {
      const mapped = TOOL_COMMANDS[tool.name]!;

      it("takes every input the tool takes, and no other", () => {
        assert.deepEqual(Object.keys(mapped.inputs).sort(), Object.keys(tool.inputSchema.properties ?? {}).sort());
      });

      it("names flags its command has", () => {
        const spec = commandSpec(mapped.command.split(" ")[0]!);
        assert.ok(spec, `no command ${mapped.command}`);
        for (const [input, how] of Object.entries(mapped.inputs) as [string, InputForm][]) {
          if ("flag" in how) {
            for (const flag of how.flag.split(" ")) {
              const name = flag.replace(/^--/, "");
              assert.ok(name in spec.options, `${tool.name}.${input}: ${mapped.command} has no ${flag}`);
            }
          }
          if ("omitted" in how) assert.ok(how.omitted.length > 20, `${tool.name}.${input} says why it is left out`);
        }
      });
    });
  }
});

describe("errors on the command line", () => {
  for (const [code, { status, fix }] of Object.entries(contract.errors)) {
    it(`${code} prints a Fix: line`, () => {
      const lines = errorLines(new ApiError(status, { code, message: "Something.", fix }), "https://mydrops.io");
      const line = lines.find((l) => l.startsWith("Fix: ") || l.startsWith("Upgrade") || l.startsWith("Plans: "));
      assert.ok(line, `${code}: ${lines.join(" | ")}`);
    });
  }

  it("names a mydrops command, not an API route, where the next step is a command", () => {
    for (const [code, status] of [["not_found", 404], ["unauthorized", 401], ["upload_expired", 410], ["conflict", 409]] as const) {
      const rest = contract.errors[code]!.fix.replace(/search or list_drops/, "GET /api/v1/search");
      const lines = errorLines(new ApiError(status, { code, message: "Something.", fix: rest }), "https://mydrops.io");
      const line = lines.find((l) => l.startsWith("Fix: ")) ?? "";
      assert.match(line, /mydrops [a-z]+/, `${code}: ${line}`);
      assert.doesNotMatch(line, /\/api\/v1/, `${code}: ${line}`);
    }
  });

  it("prints a fix when MyDrops can't be reached", () => {
    const lines = errorLines(new ApiError(0, { code: "network", message: "Could not reach MyDrops." }), "https://mydrops.io");
    assert.ok(lines.some((l) => l.startsWith("Fix: ")), lines.join(" | "));
  });
});
