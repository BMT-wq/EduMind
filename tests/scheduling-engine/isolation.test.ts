import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string) {
  return readFileSync(path.resolve(process.cwd(), rel), "utf8");
}

describe("architecture guardrails (TC-17 / modular monolith)", () => {
  it("Scheduling Engine is pure: no Prisma, HTTP fetch, or LLM SDK", () => {
    const sources = [
      read("src/modules/scheduling-engine/engine.ts"),
      read("src/modules/scheduling-engine/types.ts"),
    ].join("\n");
    for (const forbidden of [
      /@prisma/i,
      /prisma/i,
      /shared\/db/,
      /\bfetch\s*\(/,
      /openai/i,
      /gemini/i,
      /anthropic/i,
    ]) {
      expect(sources).not.toMatch(forbidden);
    }
  });

  it("planner ports are interfaces only (no LLM SDK, no provider calls)", () => {
    const source = read("src/modules/planner/ports.ts");
    for (const forbidden of [/@prisma/i, /openai/i, /gemini/i, /anthropic/i, /\bfetch\s*\(/]) {
      expect(source).not.toMatch(forbidden);
    }
  });
});
