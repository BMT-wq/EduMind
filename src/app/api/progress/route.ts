import { NextResponse } from "next/server";
import { jsonError } from "@/shared/route-helpers";
import { requireAuthFromRequest } from "@/modules/auth/session";
import { getOrCreateProfile } from "@/modules/profile/service";
import { getWeeklyProgress } from "@/modules/tasks/service";

/** Basic progress (Must-have 7 / A-14): total study minutes of DONE tasks this week. */
export async function GET(request: Request) {
  try {
    const user = await requireAuthFromRequest(request);
    const profile = await getOrCreateProfile(user.id);
    const progress = await getWeeklyProgress(user.id, profile.timezone);
    return NextResponse.json(progress);
  } catch (error) {
    return jsonError(error);
  }
}
