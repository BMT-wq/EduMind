import type { Prisma } from "@prisma/client";
import { prisma } from "@/shared/db";
import { notFound } from "@/shared/errors";
import { getOrCreateProfile } from "@/modules/profile/service";
import { parseHHMM, toLocalParts } from "@/shared/time";

type Db = Prisma.TransactionClient | typeof prisma;

export const GROUP_WINDOW_MS = 5 * 60 * 1000;
const GROUPABLE_TYPES = new Set(["SCHEDULE_CHANGE", "SCHEDULE_CONFLICT"]);
const QUIET_HOURS_TYPES = new Set(["STUDY_REMINDER"]);

export function isInSleepWindow(date: Date, timezone: string, sleepStart: string, sleepEnd: string): boolean {
  const s = parseHHMM(sleepStart);
  const e = parseHHMM(sleepEnd);
  const startMin = s.hours * 60 + s.minutes;
  const endMin = e.hours * 60 + e.minutes;
  if (startMin === endMin) return false;
  const p = toLocalParts(date, timezone);
  const cur = p.hours * 60 + p.minutes;
  return startMin < endMin ? cur >= startMin && cur < endMin : cur >= startMin || cur < endMin;
}

export interface CreateNotificationInput {
  ownerId: string;
  type: string;
  title: string;
  body: string;
  scheduledAt?: Date | null;
}

export async function createNotification(
  db: Db,
  input: CreateNotificationInput,
  now: Date = new Date(),
) {
  const profile = await db.userProfile.findUnique({ where: { ownerId: input.ownerId } });
  const timezone = profile?.timezone ?? "Asia/Ho_Chi_Minh";
  if (
    QUIET_HOURS_TYPES.has(input.type) &&
    profile &&
    isInSleepWindow(now, timezone, profile.sleepStart, profile.sleepEnd)
  ) {
    return null;
  }

  if (GROUPABLE_TYPES.has(input.type)) {
    const since = new Date(now.getTime() - GROUP_WINDOW_MS);
    const existing = await db.notification.findFirst({
      where: {
        ownerId: input.ownerId,
        type: input.type,
        readAt: null,
        createdAt: { gte: since },
      },
      orderBy: { createdAt: "desc" },
    });
    if (existing) {
      return db.notification.update({
        where: { id: existing.id },
        data: {
          title: input.title,
          body: input.body,
          groupCount: { increment: 1 },
          updatedAt: now,
        },
      });
    }
  }

  return db.notification.create({
    data: {
      ownerId: input.ownerId,
      type: input.type,
      title: input.title,
      body: input.body,
      scheduledAt: input.scheduledAt ?? null,
      createdAt: now,
      updatedAt: now,
    },
  });
}

export async function listNotifications(ownerId: string) {
  return prisma.notification.findMany({
    where: { ownerId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}

export async function markNotificationRead(ownerId: string, id: string) {
  const existing = await prisma.notification.findFirst({ where: { id, ownerId } });
  if (!existing) throw notFound();
  return prisma.notification.update({
    where: { id: existing.id },
    data: { readAt: new Date(), status: "READ" },
  });
}

export async function countUnreadNotifications(ownerId: string): Promise<number> {
  return prisma.notification.count({ where: { ownerId, readAt: null } });
}
