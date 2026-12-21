import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { assertSameOrigin, jsonError } from "@/shared/route-helpers";
import { clearSessionCookie, revokeSessionByToken, SESSION_COOKIE } from "@/modules/auth/session";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const store = await cookies();
    const token = store.get(SESSION_COOKIE)?.value;
    if (token) await revokeSessionByToken(token);
    const response = NextResponse.json({ ok: true });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return jsonError(error);
  }
}
