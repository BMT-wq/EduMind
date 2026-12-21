import { NextResponse } from "next/server";
import { parseWith } from "@/shared/validation";
import { assertSameOrigin, jsonError, readJson } from "@/shared/route-helpers";
import { requireAuthFromRequest } from "@/modules/auth/session";
import { createTask } from "@/modules/tasks/service";
import { createTaskSchema } from "@/modules/tasks/validation";
import { listTasks } from "@/modules/tasks/service";

export async function GET(request: Request) {
  try {
    const user = await requireAuthFromRequest(request);
    return NextResponse.json({ tasks: await listTasks(user.id) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireAuthFromRequest(request);
    const body = parseWith(createTaskSchema, await readJson(request));
    const task = await createTask(user.id, body);
    return NextResponse.json({ task }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
