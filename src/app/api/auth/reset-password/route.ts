import { NextResponse } from "next/server";
import { parseWith } from "@/shared/validation";
import { assertSameOrigin, jsonError, readJson } from "@/shared/route-helpers";
import { resetPassword, resetPasswordSchema } from "@/modules/auth/service";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = parseWith(resetPasswordSchema, await readJson(request));
    await resetPassword(body.token, body.password);
    return NextResponse.json({ ok: true, message: "Đã đặt lại mật khẩu. Hãy đăng nhập lại." });
  } catch (error) {
    return jsonError(error);
  }
}
