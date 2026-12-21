import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/shared/db";
import { AppError } from "@/shared/errors";
import {
  authenticateUser,
  registerUser,
  requestPasswordReset,
  resetPassword,
} from "@/modules/auth/service";
import type { MailPort } from "@/modules/auth/mail-port";
import { createSession, getSessionUserByToken, revokeSessionByToken } from "@/modules/auth/session";
import { getOrCreateProfile, updateProfile } from "@/modules/profile/service";
import { archiveTask, createTask, getTask, updateTask } from "@/modules/tasks/service";
import {
  archiveCalendarEvent,
  createCalendarEvent,
  getCalendarEvent,
  updateCalendarEvent,
} from "@/modules/calendar/service";

const hasDb = Boolean(process.env.DATABASE_URL);
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const emailA = `a-${suffix}@test.edumind.local`;
const emailB = `b-${suffix}@test.edumind.local`;
const PASSWORD = "matkhau-test-123";

const future = (days: number, hours = 20) => {
  const d = new Date(Date.now() + days * 86400000);
  d.setUTCHours(hours, 0, 0, 0);
  return d;
};

let userA: { id: string; email: string };
let userB: { id: string; email: string };

describe.skipIf(!hasDb)("DB integration (needs DATABASE_URL)", () => {
  beforeAll(async () => {
    await prisma.$connect();
    userA = await registerUser({ email: emailA, password: PASSWORD });
    userB = await registerUser({ email: emailB, password: PASSWORD });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { in: [emailA, emailB] } } });
    await prisma.$disconnect();
  });

  it("registers with hashed password, logs in, and stores only hashed session tokens", async () => {
    const row = await prisma.user.findUniqueOrThrow({ where: { id: userA.id } });
    expect(row.passwordHash).not.toBe(PASSWORD);
    expect(row.passwordHash.startsWith("$2")).toBe(true);

    const authed = await authenticateUser(emailA, PASSWORD);
    expect(authed.id).toBe(userA.id);
    await expect(authenticateUser(emailA, "wrong-password")).rejects.toMatchObject({ status: 401 });

    const { token } = await createSession(userA.id);
    expect(await getSessionUserByToken(token)).toEqual({ id: userA.id, email: emailA });
    const stored = await prisma.refreshSession.findFirstOrThrow({
      where: { ownerId: userA.id },
      orderBy: { createdAt: "desc" },
    });
    expect(stored.tokenHash).not.toBe(token);
    await revokeSessionByToken(token);
    expect(await getSessionUserByToken(token)).toBeNull();
  });

  it("reset password sends token only via MailPort and invalidates old password", async () => {
    let sent = "";
    const capture: MailPort = {
      async send(message) {
        sent = message.text;
      },
    };
    await requestPasswordReset(emailB, capture);
    const token = /([a-f0-9]{64})/.exec(sent)?.[1];
    expect(token).toBeTruthy();
    await resetPassword(token!, "matkhau-moi-456");
    await expect(authenticateUser(emailB, PASSWORD)).rejects.toMatchObject({ status: 401 });
    const ok = await authenticateUser(emailB, "matkhau-moi-456");
    expect(ok.id).toBe(userB.id);
  });

  it("TC-15: IDOR across owners returns 404 for tasks and calendar events", async () => {
    const taskA = await createTask(userA.id, {
      title: "Việc của A",
      deadlineAt: future(5),
      estimatedMinutes: 60,
      priority: "HIGH",
    });
    await expect(getTask(userB.id, taskA.id)).rejects.toMatchObject({ status: 404 });
    await expect(updateTask(userB.id, taskA.id, { title: "hack" })).rejects.toMatchObject({ status: 404 });
    await expect(archiveTask(userB.id, taskA.id)).rejects.toMatchObject({ status: 404 });

    const eventA = await createCalendarEvent(userA.id, {
      title: "Lớp của A",
      type: "CLASS",
      isLocked: true,
      date: "2030-01-07",
      startTime: "08:00",
      endTime: "10:00",
      recurrenceRule: null,
    });
    await expect(getCalendarEvent(userB.id, eventA.id)).rejects.toMatchObject({ status: 404 });
    await expect(archiveCalendarEvent(userB.id, eventA.id)).rejects.toMatchObject({ status: 404 });
    await expect(
      updateCalendarEvent(userB.id, eventA.id, { scope: "ALL", title: "hack" }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("TC-22: every scheduling CRUD bumps planning_state_revision", async () => {
    const revision = async () =>
      (await prisma.userProfile.findUniqueOrThrow({ where: { ownerId: userA.id } }))
        .planningStateRevision;
    const r0 = await revision();

    const task = await createTask(userA.id, {
      title: "Revision task",
      deadlineAt: future(6),
      estimatedMinutes: 60,
      priority: "MEDIUM",
    });
    expect(await revision()).toBe(r0 + 1);

    await updateTask(userA.id, task.id, { title: "Revision task 2" });
    expect(await revision()).toBe(r0 + 2);

    await archiveTask(userA.id, task.id);
    expect(await revision()).toBe(r0 + 3);

    const event = await createCalendarEvent(userA.id, {
      title: "Revision event",
      type: "WORK",
      isLocked: true,
      date: "2030-02-04",
      startTime: "18:00",
      endTime: "22:00",
      recurrenceRule: null,
    });
    expect(await revision()).toBe(r0 + 4);

    await updateCalendarEvent(userA.id, event.id, { scope: "ALL", title: "Revision event 2" });
    expect(await revision()).toBe(r0 + 5);

    await archiveCalendarEvent(userA.id, event.id);
    expect(await revision()).toBe(r0 + 6);

    await updateProfile(userA.id, { defaultBufferMinutes: 20 });
    expect(await revision()).toBe(r0 + 7);
  });

  it("TC-12/TC-21: recurrence exception is unique per occurrence; cancelled/overlap rules hold", async () => {
    const parent = await createCalendarEvent(userA.id, {
      title: "Lớp lặp",
      type: "CLASS",
      isLocked: true,
      date: "2030-03-04",
      startTime: "08:00",
      endTime: "10:00",
      recurrenceRule: "WEEKLY:MO,WE",
    });

    const exception = await updateCalendarEvent(userA.id, parent.id, {
      scope: "THIS",
      occurrenceStartAt: parent.startAt,
      title: "Buổi đổi tên",
    });
    expect(exception.recurrenceParentId).toBe(parent.id);

    await expect(
      updateCalendarEvent(userA.id, parent.id, {
        scope: "THIS",
        occurrenceStartAt: parent.startAt,
        title: "Trùng ngoại lệ",
      }),
    ).rejects.toMatchObject({ status: 409, code: "RECURRENCE_EXCEPTION_DUPLICATE" });

    // Overlap against an existing fixed event is rejected (including buffer-independent raw overlap).
    await expect(
      createCalendarEvent(userA.id, {
        title: "Trùng lớp",
        type: "WORK",
        isLocked: true,
        date: "2030-03-04",
        startTime: "09:00",
        endTime: "11:00",
        recurrenceRule: null,
      }),
    ).rejects.toMatchObject({ status: 409, code: "CALENDAR_OVERLAP" });

    // Archiving the parent removes all its occurrences from blocking slots.
    await archiveCalendarEvent(userA.id, parent.id);
    const free = await createCalendarEvent(userA.id, {
      title: "Sau khi archive",
      type: "WORK",
      isLocked: true,
      date: "2030-03-04",
      startTime: "08:00",
      endTime: "10:00",
      recurrenceRule: null,
    });
    expect(free.id).toBeTruthy();
    await archiveCalendarEvent(userA.id, free.id);
  });

  it("rejects deadline <= now at service boundary and keeps tight future deadlines (TC-05/TC-06)", async () => {
    await expect(
      createTask(userA.id, {
        title: "Quá hạn",
        deadlineAt: new Date(Date.now() - 1000),
        estimatedMinutes: 30,
        priority: "LOW",
      }),
    ).rejects.toMatchObject({ status: 422, code: "DEADLINE_IN_PAST" });

    const tight = await createTask(userA.id, {
      title: "Sát hạn",
      deadlineAt: new Date(Date.now() + 5 * 60000),
      estimatedMinutes: 120,
      priority: "HIGH",
    });
    expect(tight.id).toBeTruthy();
    await archiveTask(userA.id, tight.id);
  });

  it("AppError keeps HTTP status for safe mapping", () => {
    expect(new AppError(404, "NOT_FOUND", "x").status).toBe(404);
  });
});
