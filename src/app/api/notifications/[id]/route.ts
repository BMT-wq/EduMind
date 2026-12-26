import { NextResponse } from "next/server";
import { assertSameOrigin, jsonError } from "@/shared/route-helpers";
import { requireAuthFromRequest } from "@/modules/auth/session";
import { markNotificationRead } from "@/modules/notifications/repo";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, ctx: Ctx) {
  try {
    assertSameOrigin(request);
    const user = await requireAuthFromRequest(request);
    const { id } = await ctx.params;
    return NextResponse.json({ notification: await markNotificationRead(user.id, id) });
  } catch (error) {
    return jsonError(error);
  }
}
