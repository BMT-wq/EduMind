import type { Task } from "@prisma/client";
import { prisma } from "@/shared/db";
import { notFound, unprocessable } from "@/shared/errors";
import { startOfLocalWeek, addLocalDays } from "@/shared/time";
import { bumpPlanningRevision, lockOwner } from "@/modules/profile/service";
import { appendActivityLog } from "@/modules/activity-log/repo";
import type { CreateTaskInput, UpdateTaskInput } from "./validation";

export type TaskRecord = Task;

export async function listTasks(ownerId: string): Promise<TaskRecord[]> {
  return prisma.task.findMany({
    where: { ownerId },
    orderBy: [{ status: "asc" }, { deadlineAt: "asc" }],
  });
}

/** Owner-scoped lookup: another owner's id yields 404 (TC-15). */
export async function getTask(ownerId: string, id: string): Promise<TaskRecord> {
  const task = await prisma.task.findFirst({ where: { id, ownerId } });
  if (!task) throw notFound();
  return task;
}

export async function createTask(ownerId: string, input: CreateTaskInput): Promise<TaskRecord> {
  if (input.deadlineAt.getTime() <= Date.now()) {
    throw unprocessable("Deadline đã qua hoặc đúng giờ hiện tại, bạn hãy chọn lại thời gian phù hợp.", "DEADLINE_IN_PAST");
  }
  return prisma.$transaction(async (tx) => {
    await lockOwner(tx, ownerId);
    const task = await tx.task.create({
      data: {
        ownerId,
        title: input.title,
        subject: input.subject ?? null,
        deadlineAt: input.deadlineAt,
        estimatedMinutes: input.estimatedMinutes,
        priority: input.priority,
      },
    });
    await bumpPlanningRevision(tx, ownerId);
    return task;
  });
}

export async function updateTask(
  ownerId: string,
  id: string,
  input: UpdateTaskInput,
): Promise<TaskRecord> {
  if (input.deadlineAt && input.deadlineAt.getTime() <= Date.now()) {
    throw unprocessable("Deadline đã qua hoặc đúng giờ hiện tại, bạn hãy chọn lại thời gian phù hợp.", "DEADLINE_IN_PAST");
  }
  return prisma.$transaction(async (tx) => {
    await lockOwner(tx, ownerId);
    const existing = await tx.task.findFirst({ where: { id, ownerId } });
    if (!existing) throw notFound();
    const data: Record<string, unknown> = {};
    if (input.title !== undefined) data.title = input.title;
    if (input.subject !== undefined) data.subject = input.subject;
    if (input.deadlineAt !== undefined) data.deadlineAt = input.deadlineAt;
    if (input.estimatedMinutes !== undefined) data.estimatedMinutes = input.estimatedMinutes;
    if (input.priority !== undefined) data.priority = input.priority;
    if (input.actualMinutes !== undefined) data.actualMinutes = input.actualMinutes;
    if (input.status !== undefined) {
      data.status = input.status;
      if (input.status === "DONE" && existing.status !== "DONE") {
        data.completedAt = new Date();
      } else if (input.status !== "DONE") {
        data.completedAt = null;
      }
    }
    const task = await tx.task.update({ where: { id: existing.id }, data });
    await bumpPlanningRevision(tx, ownerId);
    return task;
  });
}

/** Soft-delete (ARCHIVED) so scheduling history stays intact; writes Activity Log. */
export async function archiveTask(ownerId: string, id: string): Promise<TaskRecord> {
  return prisma.$transaction(async (tx) => {
    await lockOwner(tx, ownerId);
    const existing = await tx.task.findFirst({ where: { id, ownerId } });
    if (!existing) throw notFound();
    const task = await tx.task.update({
      where: { id: existing.id },
      data: { status: "ARCHIVED" },
    });
    await bumpPlanningRevision(tx, ownerId);
    await appendActivityLog(tx, {
      ownerId,
      actorType: "USER",
      action: "ARCHIVE_TASK",
      entityType: "TASK",
      entityId: existing.id,
      beforeData: { status: existing.status },
      afterData: { status: "ARCHIVED" },
    });
    return task;
  });
}

/** A-14: sum actual_minutes (fallback estimated_minutes) of DONE tasks completed in the week. */
export function weeklyStudyMinutes(
  tasks: Array<{
    status: string;
    completedAt: Date | null;
    actualMinutes: number | null;
    estimatedMinutes: number;
  }>,
  weekStart: Date,
  weekEnd: Date,
): number {
  return tasks
    .filter(
      (t) =>
        t.status === "DONE" &&
        t.completedAt !== null &&
        t.completedAt.getTime() >= weekStart.getTime() &&
        t.completedAt.getTime() < weekEnd.getTime(),
    )
    .reduce((sum, t) => sum + (t.actualMinutes ?? t.estimatedMinutes), 0);
}

export async function getWeeklyProgress(
  ownerId: string,
  timezone: string,
  now: Date = new Date(),
): Promise<{ weekStart: Date; weekEnd: Date; minutes: number }> {
  const weekStart = startOfLocalWeek(now, timezone);
  const weekEnd = addLocalDays(weekStart, 7, timezone);
  const doneTasks = await prisma.task.findMany({
    where: { ownerId, status: "DONE" },
    select: { status: true, completedAt: true, actualMinutes: true, estimatedMinutes: true },
  });
  return { weekStart, weekEnd, minutes: weeklyStudyMinutes(doneTasks, weekStart, weekEnd) };
}
