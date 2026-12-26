import { NextResponse } from "next/server";
import { jsonError } from "@/shared/route-helpers";
import { requireAuthFromRequest } from "@/modules/auth/session";
import { listVersions } from "@/modules/planner/service";

export async function GET(request: Request) {
  try {
    const user = await requireAuthFromRequest(request);
    return NextResponse.json(await listVersions(user.id));
  } catch (error) {
    return jsonError(error);
  }
}
