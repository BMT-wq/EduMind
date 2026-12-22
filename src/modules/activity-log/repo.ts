import type { Prisma } from "@prisma/client";
import { prisma } from "@/shared/db";

export interface ActivityLogEntry {
  ownerId: string;
  actorType: "USER" | "SYSTEM" | "AI_PLANNER";
  action: string;
  entityType: string;
  entityId?: string | null;
  beforeData?: unknown;
  afterData?: unknown;
  reason?: string | null;
}

/**
 * Append-only Activity Log: this module exposes `append` and `list` only —
 * there is deliberately no update/delete API (02 §4 / AGENTS.md).
 */
export async function appendActivityLog(
  tx: Prisma.TransactionClient | typeof prisma,
  entry: ActivityLogEntry,
): Promise<void> {
  await tx.activityLog.create({
    data: {
      ownerId: entry.ownerId,
      actorType: entry.actorType,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      beforeData: (entry.beforeData ?? undefined) as Prisma.InputJsonValue | undefined,
      afterData: (entry.afterData ?? undefined) as Prisma.InputJsonValue | undefined,
      reason: entry.reason ?? null,
    },
  });
}

export async function listActivityLogs(ownerId: string) {
  return prisma.activityLog.findMany({
    where: { ownerId },
    orderBy: { createdAt: "desc" },
  });
}
