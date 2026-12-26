import { NextResponse } from "next/server";
import { z } from "zod";
import { parseWith } from "@/shared/validation";
import { assertSameOrigin, jsonError, readJson } from "@/shared/route-helpers";
import { requestPasswordReset } from "@/modules/auth/service";
import {
  assertRateLimit,
  clientRateKey,
  FORGOT_RATE_LIMIT,
  FORGOT_RATE_WINDOW_MS,
} from "@/shared/rate-limit";

const forgotSchema = z.object({
  email: z.string().trim().toLowerCase().email("Email không hợp lệ.").max(254),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = parseWith(forgotSchema, await readJson(request));
    assertRateLimit(clientRateKey(request, "auth-forgot", body.email), FORGOT_RATE_LIMIT, FORGOT_RATE_WINDOW_MS);
    await requestPasswordReset(body.email);
    // Same response whether or not the account exists (no enumeration, A-16).
    return NextResponse.json({
      ok: true,
      message: "Nếu email tồn tại, hướng dẫn đặt lại mật khẩu đã được gửi.",
    });
  } catch (error) {
    return jsonError(error);
  }
}
