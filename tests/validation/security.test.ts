import { describe, expect, it } from "vitest";
import { assertSameOrigin } from "@/shared/security";

describe("CSRF/Origin guard", () => {
  it("does not block same-origin localhost:3000 or 127.0.0.1:3000", () => {
    for (const host of ["localhost:3000", "127.0.0.1:3000"]) {
      const request = new Request(`http://${host}/api/tasks`, {
        method: "POST",
        headers: { host, origin: `http://${host}` },
      });
      expect(() => assertSameOrigin(request)).not.toThrow();
    }
  });

  it("allows requests without Origin/Referer (same-site form posts)", () => {
    const request = new Request("http://localhost:3000/api/tasks", { method: "POST" });
    expect(() => assertSameOrigin(request)).not.toThrow();
  });

  it("rejects cross-origin mutations", () => {
    const request = new Request("http://localhost:3000/api/tasks", {
      method: "POST",
      headers: { host: "localhost:3000", origin: "http://evil.example" },
    });
    expect(() => assertSameOrigin(request)).toThrow(/origin|CSRF/i);
  });
});
