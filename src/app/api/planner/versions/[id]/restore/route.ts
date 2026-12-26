import { NextResponse } from "next/server";
import { parseWith } from "@/shared/validation";
import { assertSameOrigin, jsonError, readJson } from "@/shared/route-helpers";
import { requireAuthFromRequest } from "@/modules/auth/session";
import { restoreVersion } from "@/modules/planner/service";
import { restoreVersionSchema } from "@/modules/planner/validation";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, ctx: Ctx) {
  try {
    assertSameOrigin(request);
    const user = await requireAuthFromRequest(request);
    const { id } = await ctx.params;
    const body = parseWith(restoreVersionSchema, await readJson(request));
    const result = await restoreVersion(user.id, id, body);
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
