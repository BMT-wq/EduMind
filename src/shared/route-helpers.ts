import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/shared/security";
import { badRequest, errorToResponse } from "@/shared/errors";

/** Reads a JSON body with a safe error for malformed payloads. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw badRequest("Body JSON không hợp lệ.");
  }
}

export function jsonError(error: unknown): NextResponse {
  return errorToResponse(error) as NextResponse;
}

export { assertSameOrigin };
