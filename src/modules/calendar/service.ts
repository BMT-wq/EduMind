import { Prisma, type CalendarEvent } from "@prisma/client";
import { prisma } from "@/shared/db";
import { conflict, notFound, unprocessable } from "@/shared/errors";
import { fromLocalParts, resolveOvernightTimes } from "@/shared/time";
import { bumpPlanningRevision, lockOwner } from "@/modules/profile/service";
import { appendActivityLog } from "@/modules/activity-log/repo";
import { maybeCreateConflictDraft } from "@/modules/planner/service";
import { expandRecurrence, type CalendarEventLike } from "./recurrence";
import type { CreateCalendarEventInput, UpdateCalendarEventInput } from "./validation";

type TimeShape = {
  startAt?: Date;
  endAt?: Date;
  date?: string;
  startTime?: string;
  endTime?: string;
};

function hasFullTime(input: TimeShape): boolean {
  return input.startAt instanceof Date && input.endAt instanceof Date;
}

function hasTimeOnly(input: TimeShape): boolean {
  return Boolean(input.date && input.startTime && input.endTime);
}

/** Resolves input times to UTC. Time-only with end < start crosses midnight (+1 day). */
export function resolveEventTimes(
  input: TimeShape,
  timezone: string,
): { startAt: Date; endAt: Date } {
  if (hasFullTime(input)) {
    const startAt = input.startAt!;
    const endAt = input.endAt!;
    if (endAt.getTime() <= startAt.getTime()) {
      throw unprocessable("Thời gian kết thúc phải sau thời gian bắt đầu.");
    }
    return { startAt, endAt };
  }
  if (hasTimeOnly(input)) {
    const [y, m, d] = input.date!.split("-").map(Number);
    const localDay = fromLocalParts({ year: y, month: m - 1, day: d, hours: 0, minutes: 0 }, timezone);
    try {
      const resolved = resolveOvernightTimes(localDay, input.startTime!, input.endTime!, timezone);
      return { startAt: resolved.start, endAt: resolved.end };
    } catch (error) {
      throw unprocessable(error instanceof Error ? error.message : "Giờ không hợp lệ.");
    }
  }
  throw unprocessable("Cần nhập thời gian bắt đầu và kết thúc.");
}

function toLike(e: CalendarEvent): CalendarEventLike {
  return {
    id: e.id,
    recurrenceParentId: e.recurrenceParentId,
    originalStartAt: e.originalStartAt,
    isExceptionCancelled: e.isExceptionCancelled,
    title: e.title,
    type: e.type,
    isLocked: e.isLocked,
    bufferOverrideMinutes: e.bufferOverrideMinutes,
    startAt: e.startAt,
    endAt: e.endAt,
    recurrenceRule: e.recurrenceRule,
    status: e.status,
  };
}

type Db = Prisma.TransactionClient | typeof prisma;

async function assertNoOverlap(db: Db, params: {
  ownerId: string;
  timezone: string;
  startAt: Date;
  endAt: Date;
  recurrenceRule: string | null;
  excludeIds?: string[];
  ignoreParentOccurrence?: { parentId: string; originalStartAt: Date };
}): Promise<void> {
  const { ownerId, timezone, startAt, endAt, recurrenceRule } = params;
  const exclude = new Set(params.excludeIds ?? []);
  const all = await db.calendarEvent.findMany({ where: { ownerId } });
  const existing = all.filter((e) => !exclude.has(e.id)).map(toLike);

  const DAY = 24 * 60 * 60 * 1000;
  const candidateLike: CalendarEventLike = {
    id: "__candidate__",
    recurrenceParentId: null,
    originalStartAt: null,
    isExceptionCancelled: false,
    title: "candidate",
    type: "OTHER_LOCKED",
    isLocked: true,
    bufferOverrideMinutes: null,
    startAt,
    endAt,
    recurrenceRule,
    status: "FIXED",
  };
  const horizonStart = new Date(startAt.getTime() - DAY);
  const horizonEnd = new Date(
    (recurrenceRule ? startAt.getTime() + 90 * DAY : endAt.getTime()) + DAY,
  );
  const candidateOccurrences = expandRecurrence([candidateLike], horizonStart, horizonEnd, timezone);
  const existingOccurrences = expandRecurrence(existing, horizonStart, horizonEnd, timezone).filter(
    (occ) => {
      const ignore = params.ignoreParentOccurrence;
      if (!ignore) return true;
      return !(
        occ.parentEventId === ignore.parentId &&
        occ.startAt.getTime() === ignore.originalStartAt.getTime()
      );
    },
  );

  for (const cand of candidateOccurrences) {
    for (const occ of existingOccurrences) {
      if (
        cand.startAt.getTime() < occ.endAt.getTime() &&
        cand.endAt.getTime() > occ.startAt.getTime()
      ) {
        throw conflict(
          `Lịch bị trùng với "${occ.title}". Hãy chỉnh lại giờ để tiếp tục.`,
          "CALENDAR_OVERLAP",
        );
      }
    }
  }
}

export async function listCalendarEvents(ownerId: string): Promise<CalendarEvent[]> {
  return prisma.calendarEvent.findMany({
    where: { ownerId },
    orderBy: [{ startAt: "asc" }],
  });
}

export async function getCalendarEvent(ownerId: string, id: string): Promise<CalendarEvent> {
  const event = await prisma.calendarEvent.findFirst({ where: { id, ownerId } });
  if (!event) throw notFound();
  return event;
}

export async function createCalendarEvent(
  ownerId: string,
  input: CreateCalendarEventInput,
): Promise<CalendarEvent> {
  const created = await prisma.$transaction(async (tx) => {
    await lockOwner(tx, ownerId);
    const profile = await tx.userProfile.findUniqueOrThrow({ where: { ownerId } });
    const { startAt, endAt } = resolveEventTimes(input, profile.timezone);
    const recurrenceRule = input.recurrenceRule ?? null;
    await assertNoOverlap(tx, {
      ownerId,
      timezone: profile.timezone,
      startAt,
      endAt,
      recurrenceRule,
    });
    const event = await tx.calendarEvent.create({
      data: {
        ownerId,
        title: input.title,
        type: input.type,
        isLocked: input.isLocked,
        status: input.isLocked ? "LOCKED" : "FIXED",
        bufferOverrideMinutes: input.bufferOverrideMinutes ?? null,
        startAt,
        endAt,
        recurrenceRule,
      },
    });
    await bumpPlanningRevision(tx, ownerId);
    return event;
  });
  await maybeCreateConflictDraft(ownerId);
  return created;
}

export async function updateCalendarEvent(
  ownerId: string,
  id: string,
  input: UpdateCalendarEventInput,
): Promise<CalendarEvent> {
  let updated: CalendarEvent;
  try {
    updated = await prisma.$transaction(async (tx) => {
      await lockOwner(tx, ownerId);
      const existing = await tx.calendarEvent.findFirst({ where: { id, ownerId } });
      if (!existing) throw notFound();
      const profile = await tx.userProfile.findUniqueOrThrow({ where: { ownerId } });
      const timezone = profile.timezone;

      if (input.scope === "THIS") {
        if (!existing.recurrenceRule || existing.recurrenceParentId) {
          throw unprocessable("Chỉ sửa một buổi được với sự kiện đang lặp.");
        }
        const originalStartAt = input.occurrenceStartAt!;
        const touchesTime =
          input.startAt !== undefined ||
          input.endAt !== undefined ||
          input.date !== undefined ||
          input.startTime !== undefined ||
          input.endTime !== undefined;
        let startAt: Date;
        let endAt: Date;
        if (touchesTime) {
          ({ startAt, endAt } = resolveEventTimes(input, timezone));
        } else {
          startAt = originalStartAt;
          endAt = new Date(originalStartAt.getTime() + (existing.endAt.getTime() - existing.startAt.getTime()));
        }
        const isLocked = input.isLocked ?? existing.isLocked;
        await assertNoOverlap(tx, {
          ownerId,
          timezone,
          startAt,
          endAt,
          recurrenceRule: null,
          ignoreParentOccurrence: { parentId: existing.id, originalStartAt },
        });
        const row = await tx.calendarEvent.create({
          data: {
            ownerId,
            recurrenceParentId: existing.id,
            originalStartAt,
            isExceptionCancelled: false,
            title: input.title ?? existing.title,
            type: input.type ?? existing.type,
            isLocked,
            status: isLocked ? "LOCKED" : "FIXED",
            bufferOverrideMinutes:
              input.bufferOverrideMinutes !== undefined
                ? input.bufferOverrideMinutes
                : existing.bufferOverrideMinutes,
            startAt,
            endAt,
            recurrenceRule: null,
          },
        });
        await bumpPlanningRevision(tx, ownerId);
        return row;
      }

      // scope ALL
      const touchesTime =
        input.startAt !== undefined ||
        input.endAt !== undefined ||
        input.date !== undefined ||
        input.startTime !== undefined ||
        input.endTime !== undefined;
      const startAt = touchesTime ? resolveEventTimes(input, timezone).startAt : existing.startAt;
      const endAt = touchesTime ? resolveEventTimes(input, timezone).endAt : existing.endAt;
      const recurrenceRule =
        input.recurrenceRule !== undefined ? input.recurrenceRule : existing.recurrenceRule;
      const isLocked = input.isLocked ?? existing.isLocked;

      await assertNoOverlap(tx, {
        ownerId,
        timezone,
        startAt,
        endAt,
        recurrenceRule,
        excludeIds: [existing.id],
      });

      const event = await tx.calendarEvent.update({
        where: { id: existing.id },
        data: {
          title: input.title ?? existing.title,
          type: input.type ?? existing.type,
          isLocked,
          status: existing.status === "ARCHIVED" ? "ARCHIVED" : isLocked ? "LOCKED" : "FIXED",
          bufferOverrideMinutes:
            input.bufferOverrideMinutes !== undefined
              ? input.bufferOverrideMinutes
              : existing.bufferOverrideMinutes,
          startAt,
          endAt,
          recurrenceRule,
        },
      });
      await bumpPlanningRevision(tx, ownerId);
      return event;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw conflict("Buổi lặp này đã có ngoại lệ được chỉnh sửa.", "RECURRENCE_EXCEPTION_DUPLICATE");
    }
    throw error;
  }
  await maybeCreateConflictDraft(ownerId);
  return updated;
}

/** Soft-deletes (ARCHIVED): no longer blocks slots, history kept. */
export async function archiveCalendarEvent(ownerId: string, id: string): Promise<CalendarEvent> {
  return prisma.$transaction(async (tx) => {
    await lockOwner(tx, ownerId);
    const existing = await tx.calendarEvent.findFirst({ where: { id, ownerId } });
    if (!existing) throw notFound();
    const event = await tx.calendarEvent.update({
      where: { id: existing.id },
      data: { status: "ARCHIVED" },
    });
    await bumpPlanningRevision(tx, ownerId);
    await appendActivityLog(tx, {
      ownerId,
      actorType: "USER",
      action: "ARCHIVE_CALENDAR_EVENT",
      entityType: "CALENDAR_EVENT",
      entityId: existing.id,
      beforeData: { status: existing.status },
      afterData: { status: "ARCHIVED" },
    });
    return event;
  });
}
