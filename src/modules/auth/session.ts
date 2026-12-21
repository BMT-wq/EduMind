import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/shared/db";
import { unauthorized } from "@/shared/errors";

export const SESSION_COOKIE = "edumind_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function newOpaqueToken(): string {
  return randomBytes(32).toString("hex");
}

/** Creates a DB-backed session and returns the raw token (only the hash is stored). */
export async function createSession(ownerId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = newOpaqueToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await prisma.refreshSession.create({
    data: { ownerId, tokenHash: sha256(token), expiresAt },
  });
  return { token, expiresAt };
}

export async function revokeSessionByToken(token: string): Promise<void> {
  await prisma.refreshSession.updateMany({
    where: { tokenHash: sha256(token), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllSessions(ownerId: string): Promise<void> {
  await prisma.refreshSession.updateMany({
    where: { ownerId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export interface SessionUser {
  id: string;
  email: string;
}

/** Resolves a raw session token to a user, or null when missing/expired/revoked. */
export async function getSessionUserByToken(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const session = await prisma.refreshSession.findUnique({
    where: { tokenHash: sha256(token) },
    include: { owner: { select: { id: true, email: true, status: true } } },
  });
  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) return null;
  if (session.owner.status !== "ACTIVE") return null;
  return { id: session.owner.id, email: session.owner.email };
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const store = await cookies();
  return getSessionUserByToken(store.get(SESSION_COOKIE)?.value);
}

/** Throws 401 when there is no valid session (TC-16). */
export async function requireAuth(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw unauthorized();
  return user;
}

/** Same as requireAuth but for Request-based route handlers. */
export async function requireAuthFromRequest(request: Request): Promise<SessionUser> {
  const cookieHeader = request.headers.get("cookie") ?? "";
  const match = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  const token = match ? decodeURIComponent(match.slice(SESSION_COOKIE.length + 1)) : undefined;
  const user = await getSessionUserByToken(token);
  if (!user) throw unauthorized();
  return user;
}

export function sessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
  };
}

export function attachSessionCookie(response: NextResponse, token: string, expiresAt: Date): void {
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE, "", {
    ...sessionCookieOptions(new Date(0)),
  });
}
