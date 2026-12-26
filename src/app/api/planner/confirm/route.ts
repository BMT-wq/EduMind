import { NextResponse } from "next/server";
import { parseWith } from "@/shared/validation";
import { assertSameOrigin, jsonError, readJson } from "@/shared/route-helpers";
import { requireAuthFromRequest } from "@/modules/auth/session";
import { confirmDraft } from "@/modules/planner/service";
import { confirmDraftSchema } from "@/modules/planner/validation";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireAuthFromRequest(request);
    const body = parseWith(confirmDraftSchema, await readJson(request));
    const result = await confirmDraft(user.id, body);
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
