import { z } from "zod";
import { prisma } from "@/shared/db";
import { conflict, unauthorized, badRequest } from "@/shared/errors";
import { devConsoleMailPort, type MailPort } from "./mail-port";
import { hashPassword, verifyPassword } from "./password";
import { newOpaqueToken, revokeAllSessions, sha256 } from "./session";

export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().email("Email không hợp lệ.").max(254),
  password: z.string().min(8, "Mật khẩu phải có ít nhất 8 ký tự.").max(100),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(16).max(200),
  password: z.string().min(8, "Mật khẩu phải có ít nhất 8 ký tự.").max(100),
});

export async function registerUser(input: z.infer<typeof credentialsSchema>) {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) throw conflict("Email đã được sử dụng.", "EMAIL_TAKEN");
  const passwordHash = await hashPassword(input.password);
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: { email: input.email, passwordHash },
      select: { id: true, email: true },
    });
    await tx.userProfile.create({ data: { ownerId: user.id } });
    return user;
  });
}

export async function authenticateUser(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  const ok = user ? await verifyPassword(password, user.passwordHash) : false;
  if (!user || !ok) throw unauthorized("Email hoặc mật khẩu không đúng.");
  if (user.status !== "ACTIVE") throw unauthorized("Tài khoản không hoạt động.");
  return { id: user.id, email: user.email };
}

/**
 * Always resolves (no account enumeration). For existing users stores a hashed
 * token with 30-minute expiry and sends the raw token through MailPort (A-16).
 * The token is never returned from the API.
 */
export async function requestPasswordReset(
  email: string,
  mailPort: MailPort = devConsoleMailPort,
): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user) return;
  const token = newOpaqueToken();
  await prisma.passwordResetToken.create({
    data: {
      ownerId: user.id,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    },
  });
  await mailPort.send({
    to: user.email,
    subject: "EduMind — Đặt lại mật khẩu",
    text: `Mã đặt lại mật khẩu (hết hạn sau 30 phút): ${token}`,
  });
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: sha256(token) },
  });
  if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
    throw badRequest("Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.");
  }
  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: record.ownerId }, data: { passwordHash } });
    await tx.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    });
  });
  await revokeAllSessions(record.ownerId);
}
