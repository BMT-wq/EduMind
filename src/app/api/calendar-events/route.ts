import { NextResponse } from "next/server";
import { parseWith } from "@/shared/validation";
import { assertSameOrigin, jsonError, readJson } from "@/shared/route-helpers";
import { requireAuthFromRequest } from "@/modules/auth/session";
import { createCalendarEvent, listCalendarEvents } from "@/modules/calendar/service";
import { createCalendarEventSchema } from "@/modules/calendar/validation";

export async function GET(request: Request) {
  try {
    const user = await requireAuthFromRequest(request);
    return NextResponse.json({ events: await listCalendarEvents(user.id) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireAuthFromRequest(request);
    const body = parseWith(createCalendarEventSchema, await readJson(request));
    const event = await createCalendarEvent(user.id, body);
    return NextResponse.json({ event }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
