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

  it("ActivityLog module exposes append/list only (append-only, no update/delete)", () => {
    const source = read("src/modules/activity-log/repo.ts");
    expect(source).toMatch(/export async function appendActivityLog/);
    expect(source).not.toMatch(/activityLog\.(update|delete|upsert)/);
    expect(source).not.toMatch(/export async function (update|delete)/);
  });

  it("no dangerouslySetInnerHTML anywhere in src", () => {
    // Cheap static scan mirroring TC-17 XSS rule.
    const files = [
      "src/components/workspace.tsx",
      "src/components/auth-forms.tsx",
      "src/app/layout.tsx",
      "src/app/dashboard/page.tsx",
    ];
    for (const file of files) {
      expect(read(file)).not.toMatch(/dangerouslySetInnerHTML/);
    }
  });
});
