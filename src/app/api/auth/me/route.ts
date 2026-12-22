import { NextResponse } from "next/server";
import { jsonError } from "@/shared/route-helpers";
import { requireAuthFromRequest } from "@/modules/auth/session";

/** Returns the current session user; 401 when not authenticated (TC-16). */
export async function GET(request: Request) {
  try {
    const user = await requireAuthFromRequest(request);
    return NextResponse.json({ user });
  } catch (error) {
    return jsonError(error);
  }
}
