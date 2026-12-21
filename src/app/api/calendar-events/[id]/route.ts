import { NextResponse } from "next/server";
import { parseWith } from "@/shared/validation";
import { assertSameOrigin, jsonError, readJson } from "@/shared/route-helpers";
import { requireAuthFromRequest } from "@/modules/auth/session";
import {
  archiveCalendarEvent,
  getCalendarEvent,
  updateCalendarEvent,
} from "@/modules/calendar/service";
import { updateCalendarEventSchema } from "@/modules/calendar/validation";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, ctx: Ctx) {
  try {
    const user = await requireAuthFromRequest(request);
    const { id } = await ctx.params;
    return NextResponse.json({ event: await getCalendarEvent(user.id, id) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, ctx: Ctx) {
  try {
    assertSameOrigin(request);
    const user = await requireAuthFromRequest(request);
    const { id } = await ctx.params;
    const body = parseWith(updateCalendarEventSchema, await readJson(request));
    return NextResponse.json({ event: await updateCalendarEvent(user.id, id, body) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, ctx: Ctx) {
  try {
    assertSameOrigin(request);
    const user = await requireAuthFromRequest(request);
    const { id } = await ctx.params;
    return NextResponse.json({ event: await archiveCalendarEvent(user.id, id) });
  } catch (error) {
    return jsonError(error);
  }
}
