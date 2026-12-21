import { NextResponse } from "next/server";
import { parseWith } from "@/shared/validation";
import { assertSameOrigin, jsonError, readJson } from "@/shared/route-helpers";
import { requireAuthFromRequest } from "@/modules/auth/session";
import { archiveTask, getTask, updateTask } from "@/modules/tasks/service";
import { updateTaskSchema } from "@/modules/tasks/validation";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, ctx: Ctx) {
  try {
    const user = await requireAuthFromRequest(request);
    const { id } = await ctx.params;
    return NextResponse.json({ task: await getTask(user.id, id) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request, ctx: Ctx) {
  try {
    assertSameOrigin(request);
    const user = await requireAuthFromRequest(request);
    const { id } = await ctx.params;
    const body = parseWith(updateTaskSchema, await readJson(request));
    return NextResponse.json({ task: await updateTask(user.id, id, body) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, ctx: Ctx) {
  try {
    assertSameOrigin(request);
    const user = await requireAuthFromRequest(request);
    const { id } = await ctx.params;
    return NextResponse.json({ task: await archiveTask(user.id, id) });
  } catch (error) {
    return jsonError(error);
  }
}
