import { NextResponse } from "next/server";
import { parseWith } from "@/shared/validation";
import { assertSameOrigin, jsonError, readJson } from "@/shared/route-helpers";
import { authenticateUser, credentialsSchema } from "@/modules/auth/service";
import { attachSessionCookie, createSession } from "@/modules/auth/session";
import {
  assertRateLimit,
  clientRateKey,
  LOGIN_RATE_LIMIT,
  LOGIN_RATE_WINDOW_MS,
} from "@/shared/rate-limit";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = parseWith(credentialsSchema, await readJson(request));
    assertRateLimit(clientRateKey(request, "auth-login", body.email), LOGIN_RATE_LIMIT, LOGIN_RATE_WINDOW_MS);
    const user = await authenticateUser(body.email, body.password);
    const { token, expiresAt } = await createSession(user.id);
    const response = NextResponse.json({ user });
    attachSessionCookie(response, token, expiresAt);
    return response;
  } catch (error) {
    return jsonError(error);
  }
}
