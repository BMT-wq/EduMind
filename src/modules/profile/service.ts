import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/shared/db";
import { unprocessable } from "@/shared/errors";
import { hhmmSchema } from "@/shared/validation";

const timezoneSchema = z
  .string()
  .min(1)
  .max(64)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Múi giờ không hợp lệ.");

const studyWindowSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    start: hhmmSchema,
    end: hhmmSchema,
  })
  .refine((w) => w.start !== w.end, "Khung giờ ưa thích không được trùng start/end.");

export const updateProfileSchema = z
  .object({
    displayName: z.string().trim().max(120).nullable().optional(),
    timezone: timezoneSchema.optional(),
    sleepStart: hhmmSchema.optional(),
    sleepEnd: hhmmSchema.optional(),
    preferredStudyWindows: z.array(studyWindowSchema).max(21).nullable().optional(),
    subjects: z.array(z.string().trim().min(1).max(100)).max(30).nullable().optional(),
    goals: z.string().trim().max(1000).nullable().optional(),
    defaultBufferMinutes: z.number().int().min(0).max(120).optional(),
    maxContinuousStudyMinutes: z.number().int().min(15).max(240).optional(),
    breakMinutes: z.number().int().min(0).max(60).optional(),
    minChunkMinutes: z.number().int().min(5).max(120).optional(),
    maxTaskMinutes: z.number().int().min(30).max(2400).optional(),
    dailyLoadWarningHours: z.number().int().min(1).max(24).optional(),
    dailyLoadStrongWarningHours: z.number().int().min(1).max(24).optional(),
  })
  .refine((v) => !v.sleepStart || !v.sleepEnd || v.sleepStart !== v.sleepEnd, {
    message: "Giờ ngủ bắt đầu và kết thúc không được trùng nhau.",
    path: ["sleepEnd"],
  });

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export async function getOrCreateProfile(ownerId: string) {
  return prisma.userProfile.upsert({
    where: { ownerId },
    update: {},
    create: { ownerId },
  });
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * Serializes every scheduling/planning mutation for one owner. Must be the first
 * statement in the transaction, before touching child rows (prevents deadlocks).
 */
export async function lockOwner(tx: Tx, ownerId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('edumind-planning'), hashtext(${ownerId}))`;
  await tx.userProfile.upsert({ where: { ownerId }, update: {}, create: { ownerId } });
}

export async function updateProfile(ownerId: string, input: UpdateProfileInput) {
  const data = {
    ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
    ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
    ...(input.sleepStart !== undefined ? { sleepStart: input.sleepStart } : {}),
    ...(input.sleepEnd !== undefined ? { sleepEnd: input.sleepEnd } : {}),
    ...(input.preferredStudyWindows !== undefined
      ? {
          preferredStudyWindows:
            input.preferredStudyWindows === null
              ? Prisma.DbNull
              : (input.preferredStudyWindows as Prisma.InputJsonValue),
        }
      : {}),
    ...(input.subjects !== undefined
      ? {
          subjects:
            input.subjects === null
              ? Prisma.DbNull
              : (input.subjects as Prisma.InputJsonValue),
        }
      : {}),
    ...(input.goals !== undefined ? { goals: input.goals } : {}),
    ...(input.defaultBufferMinutes !== undefined
      ? { defaultBufferMinutes: input.defaultBufferMinutes }
      : {}),
    ...(input.maxContinuousStudyMinutes !== undefined
      ? { maxContinuousStudyMinutes: input.maxContinuousStudyMinutes }
      : {}),
    ...(input.breakMinutes !== undefined ? { breakMinutes: input.breakMinutes } : {}),
    ...(input.minChunkMinutes !== undefined ? { minChunkMinutes: input.minChunkMinutes } : {}),
    ...(input.maxTaskMinutes !== undefined ? { maxTaskMinutes: input.maxTaskMinutes } : {}),
    ...(input.dailyLoadWarningHours !== undefined
      ? { dailyLoadWarningHours: input.dailyLoadWarningHours }
      : {}),
    ...(input.dailyLoadStrongWarningHours !== undefined
      ? { dailyLoadStrongWarningHours: input.dailyLoadStrongWarningHours }
      : {}),
  };

  return prisma.$transaction(async (tx) => {
    await lockOwner(tx, ownerId);
    const current = await tx.userProfile.findUniqueOrThrow({ where: { ownerId } });
    const merged = { ...current, ...data };
    if (merged.minChunkMinutes > merged.maxContinuousStudyMinutes) {
      throw unprocessable("Chunk tối thiểu không được lớn hơn thời gian học liên tục tối đa.");
    }
    return tx.userProfile.update({
      where: { ownerId },
      data: { ...data, planningStateRevision: { increment: 1 } },
    });
  });
}

/** Increments planning_state_revision in the same transaction as any scheduling-data write (TC-22). */
export async function bumpPlanningRevision(tx: Tx, ownerId: string): Promise<void> {
  await tx.userProfile.upsert({
    where: { ownerId },
    update: { planningStateRevision: { increment: 1 } },
    create: { ownerId, planningStateRevision: 1 },
  });
}
