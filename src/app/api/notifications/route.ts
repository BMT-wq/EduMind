import { NextResponse } from "next/server";
import { jsonError } from "@/shared/route-helpers";
import { requireAuthFromRequest } from "@/modules/auth/session";
import { listNotifications } from "@/modules/notifications/repo";

export async function GET(request: Request) {
  try {
    const user = await requireAuthFromRequest(request);
    return NextResponse.json({ notifications: await listNotifications(user.id) });
  } catch (error) {
    return jsonError(error);
  }
}
