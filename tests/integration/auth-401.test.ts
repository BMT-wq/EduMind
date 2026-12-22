import { describe, expect, it } from "vitest";
import { requireAuthFromRequest } from "@/modules/auth/session";
import { errorToResponse } from "@/shared/errors";
import { GET as getMe } from "@/app/api/auth/me/route";

const hasDb = Boolean(process.env.DATABASE_URL);

describe("auth guard (TC-16)", () => {
  it("rejects missing session with 401 before touching the DB", async () => {
    const request = new Request("http://localhost/api/tasks");
    await expect(requireAuthFromRequest(request)).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHORIZED",
    });
  });

  it("/api/auth/me returns 401 when not logged in", async () => {
    const response = await getMe(new Request("http://localhost/api/auth/me"));
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.error.code).toBe("UNAUTHORIZED");
  });

  it.skipIf(!hasDb)("rejects a forged/unknown session token with 401", async () => {
    const request = new Request("http://localhost/api/tasks", {
      headers: { cookie: "edumind_session=not-a-real-token" },
    });
    await expect(requireAuthFromRequest(request)).rejects.toMatchObject({ status: 401 });
  });

  it("maps AppError 401 to a safe JSON response", async () => {
    const request = new Request("http://localhost/api/tasks");
    try {
      await requireAuthFromRequest(request);
      throw new Error("should have thrown");
    } catch (error) {
      const response = errorToResponse(error);
      expect(response.status).toBe(401);
      const body = await response.json();
      expect(body.error.code).toBe("UNAUTHORIZED");
    }
  });
});
