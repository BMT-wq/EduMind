import { NextResponse } from "next/server";
import { parseWith } from "@/shared/validation";
import { assertSameOrigin, jsonError, readJson } from "@/shared/route-helpers";
import { requireAuthFromRequest } from "@/modules/auth/session";
import { getOrCreateProfile, updateProfile, updateProfileSchema } from "@/modules/profile/service";

export async function GET(request: Request) {
  try {
    const user = await requireAuthFromRequest(request);
    return NextResponse.json({ profile: await getOrCreateProfile(user.id) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireAuthFromRequest(request);
    const body = parseWith(updateProfileSchema, await readJson(request));
    return NextResponse.json({ profile: await updateProfile(user.id, body) });
  } catch (error) {
    return jsonError(error);
  }
}
