import { NextResponse } from "next/server";
import { parseWith } from "@/shared/validation";
import { assertSameOrigin, jsonError, readJson } from "@/shared/route-helpers";
import { requireAuthFromRequest } from "@/modules/auth/session";
import { createDraft, getDraftView, updateDraft } from "@/modules/planner/service";
import { patchDraftSchema, createDraftSchema } from "@/modules/planner/validation";

export async function GET(request: Request) {
  try {
    const user = await requireAuthFromRequest(request);
    const url = new URL(request.url);
    const draftId = url.searchParams.get("draftId") ?? undefined;
    return NextResponse.json(await getDraftView(user.id, draftId));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireAuthFromRequest(request);
    parseWith(createDraftSchema, await readJson(request));
    const created = await createDraft(user.id, { trigger: "MANUAL_DRAFT" });
    const view = await getDraftView(user.id, created.draft.id);
    return NextResponse.json({ ...view, meta: created.meta }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireAuthFromRequest(request);
    const body = parseWith(patchDraftSchema, await readJson(request));
    return NextResponse.json(await updateDraft(user.id, body));
  } catch (error) {
    return jsonError(error);
  }
}
