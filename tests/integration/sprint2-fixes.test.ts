import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/shared/db";
import { addLocalDays, fromLocalParts, startOfLocalDay, toLocalParts } from "@/shared/time";
import { createTask, archiveTask } from "@/modules/tasks/service";
import { createCalendarEvent, updateCalendarEvent } from "@/modules/calendar/service";
import { bumpPlanningRevision, lockOwner, updateProfile } from "@/modules/profile/service";
import {
  confirmDraft,
  createDraft,
  listVersions,
  maybeCreateConflictDraft,
  restoreVersion,
  updateDraft,
  DRAFT_DAILY_QUOTA,
} from "@/modules/planner/service";
import { createNotification } from "@/modules/notifications/repo";
import { createSession, SESSION_COOKIE } from "@/modules/auth/session";
import { GET as getNotifications } from "@/app/api/notifications/route";
import { PATCH as markReadByIdRoute } from "@/app/api/notifications/[id]/route";

const hasDb = Boolean(process.env.DATABASE_URL);
const TZ = "Asia/Ho_Chi_Minh";
const prefix = `s2fix-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const key = () => `k-${Date.now()}-${Math.random().toString(36).slice(2, 10)}-abcdef`;
const future = (days = 5) => new Date(Date.now() + days * 86400000);
const atLocal = (dayOffset: number, h: number, m = 0) => {
  const base = addLocalDays(startOfLocalDay(new Date(), TZ), dayOffset, TZ);
  const p = toLocalParts(base, TZ);
  return fromLocalParts({ ...p, hours: h, minutes: m }, TZ);
};
const WEEKDAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
function weekdayCode(date: Date): string {
  const p = toLocalParts(date, TZ);
  return WEEKDAY_CODES[new Date(Date.UTC(p.year, p.month, p.day)).getUTCDay()];
}

async function newUser(tag: string) {
  const email = `${prefix}-${tag}-${Math.random().toString(36).slice(2, 6)}@test.edumind.local`;
  const user = await prisma.user.create({ data: { email, passwordHash: "not-used-in-service-tests" } });
  await prisma.userProfile.create({ data: { ownerId: user.id, timezone: TZ } });
  return user;
}

async function addTask(ownerId: string, title = "Học Python", minutes = 60, days = 5) {
  return createTask(ownerId, {
    title,
    subject: "Python",
    deadlineAt: future(days),
    estimatedMinutes: minutes,
    priority: "MEDIUM",
  });
}

async function draftAndConfirm(ownerId: string, trigger = "MANUAL_DRAFT") {
  const created = await createDraft(ownerId, { trigger });
  const res = await confirmDraft(ownerId, {
    draftId: created.draft.id,
    expectedBaseVersionId: created.draft.basedOnVersionId,
    expectedPlanningRevision: created.profileRevision,
    idempotencyKey: key(),
    acknowledgedWarnings: true,
  });
  return res.version;
}

async function profileRevision(ownerId: string) {
  return (await prisma.userProfile.findUniqueOrThrow({ where: { ownerId } })).planningStateRevision;
}

async function activeVersion(ownerId: string) {
  return prisma.scheduleVersion.findFirst({
    where: { ownerId, status: "ACTIVE" },
    orderBy: { versionNumber: "desc" },
  });
}

describe.skipIf(!hasDb)("Sprint 2 QA fixes (real PostgreSQL)", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  it("FIX-1: concurrent drafts cannot exceed quota 19/20; concurrent confirms leave exactly one ACTIVE", async () => {
    const quotaUser = await newUser("quota");
    await addTask(quotaUser.id, "Việc quota", 30);
    for (let i = 0; i < DRAFT_DAILY_QUOTA - 1; i += 1) {
      await createDraft(quotaUser.id);
    }
    const quotaResults = await Promise.allSettled([
      createDraft(quotaUser.id),
      createDraft(quotaUser.id),
    ]);
    expect(quotaResults.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejectedQuota = quotaResults.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejectedQuota.reason).toMatchObject({ status: 429, code: "RATE_LIMITED" });
    expect(
      await prisma.scheduleVersion.count({
        where: { ownerId: quotaUser.id, trigger: "MANUAL_DRAFT" },
      }),
    ).toBe(DRAFT_DAILY_QUOTA);

    const confirmUser = await newUser("concurrent-confirm");
    await addTask(confirmUser.id, "Việc confirm", 60);
    const d1 = await createDraft(confirmUser.id);
    const d2 = await createDraft(confirmUser.id);
    const rev = await profileRevision(confirmUser.id);
    const confirmResults = await Promise.allSettled([
      confirmDraft(confirmUser.id, {
        draftId: d1.draft.id,
        expectedBaseVersionId: null,
        expectedPlanningRevision: rev,
        idempotencyKey: key(),
        acknowledgedWarnings: true,
      }),
      confirmDraft(confirmUser.id, {
        draftId: d2.draft.id,
        expectedBaseVersionId: null,
        expectedPlanningRevision: rev,
        idempotencyKey: key(),
        acknowledgedWarnings: true,
      }),
    ]);
    expect(confirmResults.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejectedConfirm = confirmResults.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejectedConfirm.reason).toMatchObject({ status: 409 });
    expect(
      await prisma.scheduleVersion.count({ where: { ownerId: confirmUser.id, status: "ACTIVE" } }),
    ).toBe(1);
    expect(
      await prisma.activityLog.count({
        where: { ownerId: confirmUser.id, action: "CONFIRM_SCHEDULE_VERSION" },
      }),
    ).toBe(1);
  });

  it("FIX-1: concurrent confirm vs timezone/event mutation is serialized (stale or cleanly applied)", async () => {
    for (const mutation of ["timezone", "event"] as const) {
      const user = await newUser(`race-${mutation}`);
      await addTask(user.id, "Việc race", 60);
      const ev = await createCalendarEvent(user.id, {
        title: "Lịch nền",
        type: "CLASS",
        isLocked: true,
        date: "2030-01-07",
        startTime: "08:00",
        endTime: "09:00",
        recurrenceRule: null,
      });
      const draft = await createDraft(user.id);
      const revBefore = draft.profileRevision;
      const activeBefore = draft.draft.basedOnVersionId;
      const confirmPromise = confirmDraft(user.id, {
        draftId: draft.draft.id,
        expectedBaseVersionId: activeBefore,
        expectedPlanningRevision: revBefore,
        idempotencyKey: key(),
        acknowledgedWarnings: true,
      });
      const mutatePromise =
        mutation === "timezone"
          ? updateProfile(user.id, { timezone: "UTC" })
          : updateCalendarEvent(user.id, ev.id, { scope: "ALL", title: "Lịch nền đã đổi" });
      const [confirmResult] = await Promise.allSettled([confirmPromise, mutatePromise]);
      const activeCount = await prisma.scheduleVersion.count({
        where: { ownerId: user.id, status: "ACTIVE" },
      });
      if (confirmResult.status === "fulfilled") {
        const active = await activeVersion(user.id);
        expect(active).toBeTruthy();
        expect(active!.basePlanningRevision).toBe(revBefore);
        expect(activeCount).toBe(1);
      } else {
        expect(confirmResult.reason).toMatchObject({ status: 409, code: "STALE_DRAFT" });
        expect(activeCount).toBe(0);
      }
    }
  });

  it("FIX-2: confirm requires acknowledgement and revalidates hard constraints", async () => {
    const user = await newUser("ack");
    await addTask(user.id, "Việc cảnh báo", 60);
    const draft = await createDraft(user.id);
    await prisma.scheduleVersion.update({
      where: { id: draft.draft.id },
      data: {
        warnings: {
          engineWarnings: [{ code: "OVERLOAD", message: "Tải học vượt 8 giờ" }],
          explanationSource: "rule_based",
          fallbackMessage: null,
        },
      },
    });
    await expect(
      confirmDraft(user.id, {
        draftId: draft.draft.id,
        expectedBaseVersionId: draft.draft.basedOnVersionId,
        expectedPlanningRevision: draft.profileRevision,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ status: 409, code: "ACKNOWLEDGEMENT_REQUIRED" });
    expect(await prisma.scheduleVersion.count({ where: { ownerId: user.id, status: "ACTIVE" } })).toBe(0);

    const accepted = await confirmDraft(user.id, {
      draftId: draft.draft.id,
      expectedBaseVersionId: draft.draft.basedOnVersionId,
      expectedPlanningRevision: draft.profileRevision,
      idempotencyKey: key(),
      acknowledgedWarnings: true,
    });
    expect(accepted.version.status).toBe("ACTIVE");
    const stored = await prisma.scheduleVersion.findUniqueOrThrow({ where: { id: accepted.version.id } });
    expect(JSON.stringify(stored.acknowledgedWarnings)).toContain("OVERLOAD");

    const conflictUser = await newUser("revalidate");
    const task = await addTask(conflictUser.id, "Việc bị lưu trữ", 60);
    const v1 = await draftAndConfirm(conflictUser.id);
    await addTask(conflictUser.id, "Việc B", 30);
    const v2 = await draftAndConfirm(conflictUser.id);
    await archiveTask(conflictUser.id, task.id);
    const rollbackDraft = await restoreVersion(conflictUser.id, v1.id, {
      idempotencyKey: key(),
      expectedBaseVersionId: v2.id,
      expectedPlanningRevision: await profileRevision(conflictUser.id),
    });
    expect(rollbackDraft.status).toBe("draft");
    const draftId = rollbackDraft.version.id;
    await expect(
      confirmDraft(conflictUser.id, {
        draftId,
        expectedBaseVersionId: rollbackDraft.version.basedOnVersionId,
        expectedPlanningRevision: await profileRevision(conflictUser.id),
        idempotencyKey: key(),
        acknowledgedWarnings: true,
      }),
    ).rejects.toMatchObject({ status: 409, code: "DRAFT_CONSTRAINT_VIOLATION" });
    const active = await activeVersion(conflictUser.id);
    expect(active?.id).toBe(v2.id);
  });

  it("FIX-3: idempotency key is bound to operation/target/payload for confirm and restore", async () => {
    const user = await newUser("idem");
    await addTask(user.id, "Việc idem", 60);
    const d1 = await createDraft(user.id);
    const confirmKey = key();
    const confirmInput = {
      draftId: d1.draft.id,
      expectedBaseVersionId: d1.draft.basedOnVersionId,
      expectedPlanningRevision: d1.profileRevision,
      idempotencyKey: confirmKey,
      acknowledgedWarnings: true,
    };
    const first = await confirmDraft(user.id, confirmInput);
    const retry = await confirmDraft(user.id, confirmInput);
    expect(retry.replayed).toBe(true);
    expect(retry.version.id).toBe(first.version.id);

    const d2 = await createDraft(user.id);
    await expect(
      confirmDraft(user.id, {
        ...confirmInput,
        draftId: d2.draft.id,
        expectedBaseVersionId: d2.draft.basedOnVersionId,
        expectedPlanningRevision: d2.profileRevision,
      }),
    ).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_CONFLICT" });
    expect(await prisma.scheduleVersion.count({ where: { ownerId: user.id, status: "ACTIVE" } })).toBe(1);

    const v2 = await confirmDraft(user.id, {
      draftId: d2.draft.id,
      expectedBaseVersionId: d2.draft.basedOnVersionId,
      expectedPlanningRevision: d2.profileRevision,
      idempotencyKey: key(),
      acknowledgedWarnings: true,
    });
    expect(v2.version.status).toBe("ACTIVE");

    const restoreKey = key();
    const restoreInput = {
      idempotencyKey: restoreKey,
      expectedBaseVersionId: v2.version.id,
      expectedPlanningRevision: await profileRevision(user.id),
    };
    const restored = await restoreVersion(user.id, first.version.id, restoreInput);
    expect(restored.status).toBe("restored");
    const restoreRetry = await restoreVersion(user.id, first.version.id, restoreInput);
    expect(restoreRetry.replayed).toBe(true);
    expect(restoreRetry.version.id).toBe(restored.version.id);

    await expect(restoreVersion(user.id, v2.version.id, restoreInput)).rejects.toMatchObject({
      status: 409,
      code: "IDEMPOTENCY_CONFLICT",
    });
    const d3 = await createDraft(user.id);
    await expect(
      confirmDraft(user.id, {
        draftId: d3.draft.id,
        expectedBaseVersionId: d3.draft.basedOnVersionId,
        expectedPlanningRevision: d3.profileRevision,
        idempotencyKey: restoreKey,
        acknowledgedWarnings: true,
      }),
    ).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_CONFLICT" });
  });

  it("FIX-5: weekly recurrence and moved exception overlapping ACTIVE create EVENT_CONFLICT; moved-out exception does not", async () => {
    const user = await newUser("recurring");
    await addTask(user.id, "Việc lặp", 60);
    const active = await draftAndConfirm(user.id);
    const block = active.blocks[0];
    const blockStart = new Date(block.startAt);
    const blockEnd = new Date(block.endAt);
    const dayMs = 24 * 60 * 60 * 1000;
    const code = weekdayCode(blockStart);

    // Weekly parent started last week; only this week's occurrence overlaps ACTIVE.
    await createCalendarEvent(user.id, {
      title: "Ca lặp tuần trước",
      type: "WORK",
      isLocked: true,
      startAt: new Date(blockStart.getTime() - 7 * dayMs),
      endAt: new Date(blockEnd.getTime() - 7 * dayMs),
      recurrenceRule: `WEEKLY:${code}`,
    });
    const draft1 = await prisma.scheduleVersion.findFirst({
      where: { ownerId: user.id, status: "DRAFT", trigger: "EVENT_CONFLICT" },
    });
    expect(draft1).toBeTruthy();
    expect((await activeVersion(user.id))?.id).toBe(active.id);

    // Exception moved into the active block triggers a conflict draft.
    const user2 = await newUser("recurring-exception-in");
    await addTask(user2.id, "Việc lặp ngoại lệ", 60);
    const active2 = await draftAndConfirm(user2.id);
    const b2 = active2.blocks[0];
    const twoHours = 2 * 60 * 60 * 1000;
    const parentStart = new Date(new Date(b2.startAt).getTime() - 7 * dayMs + twoHours);
    const parentEnd = new Date(new Date(b2.endAt).getTime() - 7 * dayMs + twoHours);
    await createCalendarEvent(user2.id, {
      title: "Ca lặp không trùng",
      type: "WORK",
      isLocked: true,
      startAt: parentStart,
      endAt: parentEnd,
      recurrenceRule: `WEEKLY:${weekdayCode(parentStart)}`,
    });
    expect(
      await prisma.scheduleVersion.count({
        where: { ownerId: user2.id, status: "DRAFT", trigger: "EVENT_CONFLICT" },
      }),
    ).toBe(0);
    const minuteStart = (d: Date) => fromLocalParts(toLocalParts(d, TZ), TZ);
    const occurrenceStart = minuteStart(new Date(new Date(b2.startAt).getTime() + twoHours));
    await updateCalendarEvent(user2.id, (await prisma.calendarEvent.findFirstOrThrow({ where: { ownerId: user2.id } })).id, {
      scope: "THIS",
      occurrenceStartAt: occurrenceStart,
      startAt: new Date(new Date(b2.startAt).getTime() + 10 * 60 * 1000),
      endAt: new Date(new Date(b2.startAt).getTime() + 30 * 60 * 1000),
    });
    expect(
      await prisma.scheduleVersion.count({
        where: { ownerId: user2.id, status: "DRAFT", trigger: "EVENT_CONFLICT" },
      }),
    ).toBe(1);

    // Moving the overlapping occurrence out of the active range must not create a new conflict draft.
    const user3 = await newUser("recurring-exception-out");
    await addTask(user3.id, "Việc lặp dời ra", 60);
    const active3 = await draftAndConfirm(user3.id);
    const b3 = active3.blocks[0];
    const parent3 = await createCalendarEvent(user3.id, {
      title: "Ca lặp trùng rồi dời",
      type: "WORK",
      isLocked: true,
      startAt: new Date(new Date(b3.startAt).getTime() - 7 * dayMs),
      endAt: new Date(new Date(b3.endAt).getTime() - 7 * dayMs),
      recurrenceRule: `WEEKLY:${weekdayCode(new Date(b3.startAt))}`,
    });
    const createdDraft = await prisma.scheduleVersion.findFirstOrThrow({
      where: { ownerId: user3.id, status: "DRAFT", trigger: "EVENT_CONFLICT" },
    });
    await prisma.scheduleVersion.update({
      where: { id: createdDraft.id },
      data: { status: "ARCHIVED" },
    });
    await updateCalendarEvent(user3.id, parent3.id, {
      scope: "THIS",
      occurrenceStartAt: minuteStart(new Date(b3.startAt)),
      startAt: new Date(new Date(b3.startAt).getTime() + twoHours),
      endAt: new Date(new Date(b3.endAt).getTime() + twoHours),
    });
    expect(
      await prisma.scheduleVersion.count({
        where: { ownerId: user3.id, status: "DRAFT", trigger: "EVENT_CONFLICT" },
      }),
    ).toBe(0);
    // Cancelled exception also stays clean.
    const parent3Occurrence = await prisma.calendarEvent.findFirstOrThrow({
      where: { ownerId: user3.id, recurrenceParentId: parent3.id },
    });
    await prisma.calendarEvent.update({
      where: { id: parent3Occurrence.id },
      data: { isExceptionCancelled: true, status: "ARCHIVED" },
    });
    await maybeCreateConflictDraft(user3.id);
    expect(
      await prisma.scheduleVersion.count({
        where: { ownerId: user3.id, status: "DRAFT", trigger: "EVENT_CONFLICT" },
      }),
    ).toBe(0);
  });

  it("FIX-6: restore requires expected revision/base version under lock and rejects stale after timezone change", async () => {
    const user = await newUser("restore-stale");
    await addTask(user.id, "Việc A", 60);
    const v1 = await draftAndConfirm(user.id);
    await addTask(user.id, "Việc B", 30);
    const v2 = await draftAndConfirm(user.id);
    const rev = await profileRevision(user.id);

    await expect(
      restoreVersion(user.id, v1.id, {
        idempotencyKey: key(),
        expectedBaseVersionId: v2.id,
        expectedPlanningRevision: rev - 1,
      }),
    ).rejects.toMatchObject({ status: 409, code: "STALE_DRAFT" });
    await updateProfile(user.id, { timezone: "UTC" });
    const revAfterTz = await profileRevision(user.id);
    await expect(
      restoreVersion(user.id, v1.id, {
        idempotencyKey: key(),
        expectedBaseVersionId: v2.id,
        expectedPlanningRevision: rev,
      }),
    ).rejects.toMatchObject({ status: 409, code: "STALE_DRAFT" });
    await expect(
      restoreVersion(user.id, v1.id, {
        idempotencyKey: key(),
        expectedBaseVersionId: null,
        expectedPlanningRevision: revAfterTz,
      }),
    ).rejects.toMatchObject({ status: 409, code: "STALE_DRAFT" });
    expect((await activeVersion(user.id))?.id).toBe(v2.id);
  });

  it("FIX-7: PATCH draft after 60s accepts edits to changed blocks while unchanged past blocks stay", async () => {
    const user = await newUser("patch-old");
    await addTask(user.id, "Việc dài", 180, 10);
    const draft = await createDraft(user.id);
    expect(draft.draft.blocks.length).toBeGreaterThanOrEqual(2);
    const [oldBlock, targetBlock] = draft.draft.blocks;
    const oldStart = atLocal(-2, 10, 0);
    const oldEnd = atLocal(-2, 11, 0);
    await prisma.scheduleBlock.update({
      where: { id: oldBlock.id },
      data: { startAt: oldStart, endAt: oldEnd },
    });
    const newStart = atLocal(6, 10, 0);
    const newEnd = atLocal(6, 11, 0);
    const view = await updateDraft(user.id, {
      draftId: draft.draft.id,
      edits: [{ blockId: targetBlock.id, startAt: newStart, endAt: newEnd }],
    });
    const moved = view.draft!.blocks.find((b) => b.id === targetBlock.id)!;
    expect(new Date(moved.startAt).toISOString()).toBe(newStart.toISOString());

    await expect(
      updateDraft(user.id, {
        draftId: draft.draft.id,
        edits: [
          {
            blockId: oldBlock.id,
            startAt: atLocal(-2, 12, 0),
            endAt: atLocal(-2, 13, 0),
          },
        ],
      }),
    ).rejects.toMatchObject({ status: 409, code: "DRAFT_CONSTRAINT_VIOLATION" });

    // Confirm must accept an unchanged block that is already older than 60s.
    const confirmed = await confirmDraft(user.id, {
      draftId: draft.draft.id,
      expectedBaseVersionId: draft.draft.basedOnVersionId,
      expectedPlanningRevision: draft.profileRevision,
      idempotencyKey: key(),
      acknowledgedWarnings: true,
    });
    expect(confirmed.version.status).toBe("ACTIVE");
    expect(
      confirmed.version.blocks.some((b) => new Date(b.startAt).getTime() === oldStart.getTime()),
    ).toBe(true);
  });

  it("FIX-7b: PATCH accepts no-op past edits, rejects real past moves, and still updates changed blocks", async () => {
    const user = await newUser("patch-noop");
    await addTask(user.id, "Việc dài", 180, 10);
    const draft = await createDraft(user.id);
    expect(draft.draft.blocks.length).toBeGreaterThanOrEqual(2);
    const [oldBlock, targetBlock] = draft.draft.blocks;
    const oldStart = atLocal(-2, 10, 0);
    const oldEnd = atLocal(-2, 11, 0);
    await prisma.scheduleBlock.update({
      where: { id: oldBlock.id },
      data: { startAt: oldStart, endAt: oldEnd },
    });

    const noop = await updateDraft(user.id, {
      draftId: draft.draft.id,
      edits: [{ blockId: oldBlock.id, startAt: oldStart, endAt: oldEnd }],
    });
    const unchanged = noop.draft!.blocks.find((b) => b.id === oldBlock.id)!;
    expect(new Date(unchanged.startAt).getTime()).toBe(oldStart.getTime());
    expect(unchanged.origin).toBe("ENGINE");
    expect(unchanged.isManuallyEdited).toBe(false);

    await expect(
      updateDraft(user.id, {
        draftId: draft.draft.id,
        edits: [{ blockId: oldBlock.id, startAt: atLocal(-2, 12, 0), endAt: atLocal(-2, 13, 0) }],
      }),
    ).rejects.toMatchObject({ status: 409, code: "DRAFT_CONSTRAINT_VIOLATION" });

    const newStart = atLocal(6, 10, 0);
    const newEnd = atLocal(6, 11, 0);
    const mixed = await updateDraft(user.id, {
      draftId: draft.draft.id,
      edits: [
        { blockId: oldBlock.id, startAt: oldStart, endAt: oldEnd },
        { blockId: targetBlock.id, startAt: newStart, endAt: newEnd },
      ],
    });
    const oldAfter = mixed.draft!.blocks.find((b) => b.id === oldBlock.id)!;
    const moved = mixed.draft!.blocks.find((b) => b.id === targetBlock.id)!;
    expect(new Date(oldAfter.startAt).getTime()).toBe(oldStart.getTime());
    expect(oldAfter.origin).toBe("ENGINE");
    expect(oldAfter.isManuallyEdited).toBe(false);
    expect(new Date(moved.startAt).toISOString()).toBe(newStart.toISOString());
    expect(moved.origin).toBe("USER_MANUAL");
    expect(moved.isManuallyEdited).toBe(true);
  });

  it("FIX-8: notification routes keep owner scoping (404 IDOR) and mark-read works", async () => {
    const user = await newUser("notif-owner");
    const other = await newUser("notif-other");
    const notification = await createNotification(prisma, {
      ownerId: user.id,
      type: "SCHEDULE_CHANGE",
      title: "Đổi lịch",
      body: "Thông báo kiểm thử",
    });
    expect(notification).not.toBeNull();
    const session = await createSession(user.id);
    const otherSession = await createSession(other.id);
    const cookie = (token: string) => ({ cookie: `${SESSION_COOKIE}=${token}`, host: "localhost:3000" });

    const listRes = await getNotifications(
      new Request("http://localhost:3000/api/notifications", { headers: cookie(session.token) }),
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.notifications.some((n: { id: string }) => n.id === notification!.id)).toBe(true);

    const idorRes = await markReadByIdRoute(
      new Request(`http://localhost:3000/api/notifications/${notification!.id}`, {
        method: "PATCH",
        headers: cookie(otherSession.token),
      }),
      { params: Promise.resolve({ id: notification!.id }) },
    );
    expect(idorRes.status).toBe(404);

    const okRes = await markReadByIdRoute(
      new Request(`http://localhost:3000/api/notifications/${notification!.id}`, {
        method: "PATCH",
        headers: cookie(session.token),
      }),
      { params: Promise.resolve({ id: notification!.id }) },
    );
    expect(okRes.status).toBe(200);
    const okBody = await okRes.json();
    expect(okBody.notification.readAt).toBeTruthy();
  });

  it("FIX-001 #1: createDraft retries when scheduling data changes during AI planning", async () => {
    const user = await newUser("snapshot");
    await addTask(user.id, "Việc ban đầu", 30);

    let releaseLock!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    let lockAcquired!: () => void;
    const locked = new Promise<void>((resolve) => {
      lockAcquired = resolve;
    });
    let newTaskId = "";

    const mutation = prisma.$transaction(async (tx) => {
      await lockOwner(tx, user.id);
      lockAcquired();
      await gate;
      const created = await tx.task.create({
        data: {
          ownerId: user.id,
          title: "Việc thêm trong lúc lập lịch",
          subject: "Python",
          deadlineAt: future(6),
          estimatedMinutes: 30,
          priority: "HIGH",
        },
      });
      newTaskId = created.id;
      await bumpPlanningRevision(tx, user.id);
      return created;
    });
    await locked;
    const draftPromise = createDraft(user.id);
    await new Promise((resolve) => setTimeout(resolve, 250));
    releaseLock();
    const [, draft] = await Promise.all([mutation, draftPromise]);

    const revision = await profileRevision(user.id);
    expect(draft.profileRevision).toBe(revision);
    expect(draft.draft.basePlanningRevision).toBe(revision);
    expect(draft.draft.blocks.some((b) => b.taskId === newTaskId)).toBe(true);
  });

  it("FIX-001 #3 evidence: replay is owner-scoped and bound to the exact version/action", async () => {
    const owner = await newUser("idem-owner");
    const other = await newUser("idem-other");
    await addTask(owner.id, "Việc owner", 60);
    await addTask(other.id, "Việc other", 60);
    const sharedKey = key();
    const d1 = await createDraft(owner.id);
    const d2 = await createDraft(other.id);

    const ownerInput = {
      draftId: d1.draft.id,
      expectedBaseVersionId: d1.draft.basedOnVersionId,
      expectedPlanningRevision: d1.profileRevision,
      idempotencyKey: sharedKey,
      acknowledgedWarnings: true,
    };
    const ownerFirst = await confirmDraft(owner.id, ownerInput);
    const otherFirst = await confirmDraft(other.id, {
      draftId: d2.draft.id,
      expectedBaseVersionId: d2.draft.basedOnVersionId,
      expectedPlanningRevision: d2.profileRevision,
      idempotencyKey: sharedKey,
      acknowledgedWarnings: true,
    });
    expect(otherFirst.replayed).toBe(false);
    expect(otherFirst.version.id).not.toBe(ownerFirst.version.id);

    const ownerLog = await prisma.activityLog.findFirst({
      where: {
        ownerId: owner.id,
        entityType: "SCHEDULE_VERSION",
        entityId: ownerFirst.version.id,
        action: "CONFIRM_SCHEDULE_VERSION",
      },
    });
    const ownerFingerprint = (ownerLog?.afterData as { idempotencyFingerprint?: string } | null)
      ?.idempotencyFingerprint;
    expect(ownerFingerprint).toMatch(/^[a-f0-9]{64}$/);

    // A newer decoy log owned by another user must not affect owner replay.
    await prisma.activityLog.create({
      data: {
        ownerId: other.id,
        actorType: "USER",
        action: "CONFIRM_SCHEDULE_VERSION",
        entityType: "SCHEDULE_VERSION",
        entityId: ownerFirst.version.id,
        afterData: { idempotencyFingerprint: "0".repeat(64) },
        createdAt: new Date(Date.now() + 60_000),
      },
    });
    const replay = await confirmDraft(owner.id, ownerInput);
    expect(replay.replayed).toBe(true);
    expect(replay.version.id).toBe(ownerFirst.version.id);
  });

  it("FIX-001 #5 buffer: expands recurrence window, honors override > profile > 15, and dedupes consecutive/concurrent conflicts", async () => {
    const minute = 60_000;

    // Profile default 20 (not fallback 15) catches an event 18 minutes after the block.
    const userDefault = await newUser("buffer-default");
    await updateProfile(userDefault.id, { defaultBufferMinutes: 20 });
    await addTask(userDefault.id, "Việc buffer mặc định", 60);
    const activeDefault = await draftAndConfirm(userDefault.id);
    const dBlock = activeDefault.blocks[0];
    const dStart = new Date(dBlock.startAt);
    const dEnd = new Date(dBlock.endAt);
    await createCalendarEvent(userDefault.id, {
      title: "Ca sát sau khối",
      type: "WORK",
      isLocked: true,
      startAt: new Date(dEnd.getTime() + 18 * minute),
      endAt: new Date(dEnd.getTime() + 40 * minute),
      recurrenceRule: null,
    });
    expect(
      await prisma.scheduleVersion.count({
        where: { ownerId: userDefault.id, status: "DRAFT", trigger: "EVENT_CONFLICT" },
      }),
    ).toBe(1);
    // Second consecutive conflicting event must reuse the existing conflict draft.
    await createCalendarEvent(userDefault.id, {
      title: "Ca sát trước khối",
      type: "WORK",
      isLocked: true,
      startAt: new Date(dStart.getTime() - 35 * minute),
      endAt: new Date(dStart.getTime() - 15 * minute),
      recurrenceRule: null,
    });
    expect(
      await prisma.scheduleVersion.count({
        where: { ownerId: userDefault.id, status: "DRAFT", trigger: "EVENT_CONFLICT" },
      }),
    ).toBe(1);

    // Event override 45 > default 15: raw event starts 30 minutes after the block,
    // so expansion must extend the recurrence window by the max buffer.
    const userOverride = await newUser("buffer-override");
    await addTask(userOverride.id, "Việc buffer override", 60);
    const activeOverride = await draftAndConfirm(userOverride.id);
    const oEnd = new Date(activeOverride.blocks[0].endAt);
    await createCalendarEvent(userOverride.id, {
      title: "Ca xa có đệm 45",
      type: "WORK",
      isLocked: true,
      startAt: new Date(oEnd.getTime() + 30 * minute),
      endAt: new Date(oEnd.getTime() + 50 * minute),
      bufferOverrideMinutes: 45,
      recurrenceRule: null,
    });
    expect(
      await prisma.scheduleVersion.count({
        where: { ownerId: userOverride.id, status: "DRAFT", trigger: "EVENT_CONFLICT" },
      }),
    ).toBe(1);

    // Explicit override 0 must beat the 15/20 default and not create a false conflict.
    const userZero = await newUser("buffer-zero");
    await addTask(userZero.id, "Việc buffer 0", 60);
    const activeZero = await draftAndConfirm(userZero.id);
    const zEnd = new Date(activeZero.blocks[0].endAt);
    await createCalendarEvent(userZero.id, {
      title: "Ca đệm 0",
      type: "WORK",
      isLocked: true,
      startAt: new Date(zEnd.getTime() + 2 * minute),
      endAt: new Date(zEnd.getTime() + 22 * minute),
      bufferOverrideMinutes: 0,
      recurrenceRule: null,
    });
    expect(
      await prisma.scheduleVersion.count({
        where: { ownerId: userZero.id, status: "DRAFT", trigger: "EVENT_CONFLICT" },
      }),
    ).toBe(0);

    // Concurrent calendar mutations must still leave exactly one conflict draft.
    const userConcurrent = await newUser("buffer-concurrent");
    await addTask(userConcurrent.id, "Việc buffer đồng thời", 60);
    const activeConcurrent = await draftAndConfirm(userConcurrent.id);
    const cBlock = activeConcurrent.blocks[0];
    const cStart = new Date(cBlock.startAt);
    const cEnd = new Date(cBlock.endAt);
    const results = await Promise.allSettled([
      createCalendarEvent(userConcurrent.id, {
        title: "Ca đồng thời A",
        type: "WORK",
        isLocked: true,
        startAt: new Date(cEnd.getTime() + 30 * minute),
        endAt: new Date(cEnd.getTime() + 50 * minute),
        bufferOverrideMinutes: 45,
        recurrenceRule: null,
      }),
      createCalendarEvent(userConcurrent.id, {
        title: "Ca đồng thời B",
        type: "WORK",
        isLocked: true,
        startAt: new Date(cStart.getTime() - 60 * minute),
        endAt: new Date(cStart.getTime() - 30 * minute),
        bufferOverrideMinutes: 45,
        recurrenceRule: null,
      }),
    ]);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(
      await prisma.scheduleVersion.count({
        where: { ownerId: userConcurrent.id, status: "DRAFT", trigger: "EVENT_CONFLICT" },
      }),
    ).toBe(1);
  });

  it("FIX-001 #6 sync: listVersions revision and activeVersionId stay in sync through confirm, restore and mutations", async () => {
    const user = await newUser("sync");
    const initial = await listVersions(user.id);
    expect(initial.activeVersionId).toBeNull();
    expect(initial.profileRevision).toBe(await profileRevision(user.id));

    await addTask(user.id, "Việc A", 60);
    const afterTaskCreate = await listVersions(user.id);
    expect(afterTaskCreate.activeVersionId).toBeNull();
    expect(afterTaskCreate.profileRevision).toBe(await profileRevision(user.id));

    const d1 = await createDraft(user.id);
    const afterDraft = await listVersions(user.id);
    expect(afterDraft.activeVersionId).toBeNull();
    expect(afterDraft.profileRevision).toBe(await profileRevision(user.id));
    expect(d1.profileRevision).toBe(afterDraft.profileRevision);
    const v1 = await confirmDraft(user.id, {
      draftId: d1.draft.id,
      expectedBaseVersionId: d1.draft.basedOnVersionId,
      expectedPlanningRevision: d1.profileRevision,
      idempotencyKey: key(),
      acknowledgedWarnings: true,
    });
    const afterV1 = await listVersions(user.id);
    expect(afterV1.activeVersionId).toBe(v1.version.id);
    expect(afterV1.profileRevision).toBe(await profileRevision(user.id));

    const taskB = await addTask(user.id, "Việc B", 30);
    const afterTaskB = await listVersions(user.id);
    expect(afterTaskB.activeVersionId).toBe(v1.version.id);
    expect(afterTaskB.profileRevision).toBe(await profileRevision(user.id));
    const d2 = await createDraft(user.id);
    const v2 = await confirmDraft(user.id, {
      draftId: d2.draft.id,
      expectedBaseVersionId: d2.draft.basedOnVersionId,
      expectedPlanningRevision: d2.profileRevision,
      idempotencyKey: key(),
      acknowledgedWarnings: true,
    });
    expect(v2.version.id).not.toBe(v1.version.id);
    expect((await listVersions(user.id)).activeVersionId).toBe(v2.version.id);

    await archiveTask(user.id, taskB.id);
    const afterArchive = await listVersions(user.id);
    expect(afterArchive.activeVersionId).toBe(v2.version.id);
    expect(afterArchive.profileRevision).toBe(await profileRevision(user.id));

    const restoreRevision = await profileRevision(user.id);
    const restored = await restoreVersion(user.id, v1.version.id, {
      idempotencyKey: key(),
      expectedBaseVersionId: v2.version.id,
      expectedPlanningRevision: restoreRevision,
    });
    expect(restored.status).toBe("restored");
    const afterRestore = await listVersions(user.id);
    expect(afterRestore.activeVersionId).toBe(restored.version.id);
    expect(afterRestore.profileRevision).toBe(await profileRevision(user.id));

    await createCalendarEvent(user.id, {
      title: "Lịch nền xa",
      type: "CLASS",
      isLocked: true,
      date: "2031-01-06",
      startTime: "08:00",
      endTime: "09:00",
      recurrenceRule: null,
    });
    await updateProfile(user.id, { defaultBufferMinutes: 25 });
    const afterMutations = await listVersions(user.id);
    expect(afterMutations.activeVersionId).toBe(restored.version.id);
    expect(afterMutations.profileRevision).toBe(await profileRevision(user.id));
  });
});
