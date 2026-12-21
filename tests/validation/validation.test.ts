import { describe, expect, it } from "vitest";
import { parseStrictInt, estimatedMinutesSchema, isDeadlineInFuture } from "@/shared/validation";
import { resolveOvernightTimes, splitMinutesByLocalDay, fromLocalParts, toLocalParts } from "@/shared/time";
import { createTaskSchema } from "@/modules/tasks/validation";
import { createCalendarEventSchema, updateCalendarEventSchema } from "@/modules/calendar/validation";
import { expandRecurrence, isValidRecurrenceRule } from "@/modules/calendar/recurrence";
import { resolveEventTimes } from "@/modules/calendar/service";
import { weeklyStudyMinutes } from "@/modules/tasks/service";

const TZ = "Asia/Ho_Chi_Minh";
const at = (y: number, m: number, d: number, h: number, min = 0) =>
  fromLocalParts({ year: y, month: m - 1, day: d, hours: h, minutes: min }, TZ);

describe("strict integer validation (TC-07)", () => {
  it("rejects decimals, trailing junk, negatives and empty strings", () => {
    for (const bad of ["1.5", "12abc", "", " ", "-5", "1e3", 1.5, NaN]) {
      expect(() => parseStrictInt(bad)).toThrow();
    }
    expect(parseStrictInt("120")).toBe(120);
    expect(parseStrictInt(120)).toBe(120);
  });

  it("estimatedMinutes schema accepts 1..2400 and rejects everything else with split hint", () => {
    expect(estimatedMinutesSchema.parse("1")).toBe(1);
    expect(estimatedMinutesSchema.parse(120)).toBe(120);
    expect(estimatedMinutesSchema.parse("2400")).toBe(2400);

    for (const bad of ["0", 0, "-3", "1.5", "12abc", "abc", 2401, "2401"]) {
      expect(estimatedMinutesSchema.safeParse(bad).success).toBe(false);
    }
    const tooBig = estimatedMinutesSchema.safeParse("2401");
    expect(tooBig.success).toBe(false);
    if (!tooBig.success) {
      expect(tooBig.error.issues[0].message).toContain("chia nhỏ");
    }
  });
});

describe("deadline validation (TC-05 / TC-06)", () => {
  const now = at(2026, 12, 21, 10, 0);

  it("blocks deadline <= now, allows any future deadline including very tight ones", () => {
    expect(isDeadlineInFuture(at(2026, 12, 21, 9, 59), now)).toBe(false);
    expect(isDeadlineInFuture(now, now)).toBe(false);
    expect(isDeadlineInFuture(at(2026, 12, 21, 10, 1), now)).toBe(true);
    // Tight-but-future deadline: valid form input; engine reports the conflict.
    expect(isDeadlineInFuture(at(2026, 12, 21, 10, 5), now)).toBe(true);
  });

  it("createTaskSchema accepts a tight future deadline (no form-level rejection)", () => {
    const parsed = createTaskSchema.safeParse({
      title: "Ôn thi",
      deadlineAt: at(2026, 12, 21, 10, 15).toISOString(),
      estimatedMinutes: 120,
      priority: "HIGH",
    });
    expect(parsed.success).toBe(true);
  });

  it("createTaskSchema rejects bad estimated_minutes", () => {
    expect(
      createTaskSchema.safeParse({
        title: "X",
        deadlineAt: at(2026, 12, 25, 20, 0).toISOString(),
        estimatedMinutes: "1.5",
      }).success,
    ).toBe(false);
  });
});

describe("overnight events (TC-11)", () => {
  it("resolves time-only end < start as +1 day and blocks start == end", () => {
    const { start, end } = resolveOvernightTimes(at(2026, 12, 21, 0), "23:00", "01:00", TZ);
    expect(end.getTime() - start.getTime()).toBe(2 * 60 * 60 * 1000);
    const p = toLocalParts(end, TZ);
    expect([p.day, p.hours, p.minutes]).toEqual([22, 1, 0]);
    expect(() => resolveOvernightTimes(at(2026, 12, 21, 0), "23:00", "23:00", TZ)).toThrow();

    const sleep = resolveOvernightTimes(at(2026, 12, 21, 0), "23:00", "06:00", TZ);
    expect((sleep.end.getTime() - sleep.start.getTime()) / 3600000).toBe(7);
  });

  it("calendar schema accepts overnight time-only but rejects full datetime end <= start", () => {
    const ok = createCalendarEventSchema.safeParse({
      title: "Ca đêm",
      type: "WORK",
      isLocked: true,
      date: "2026-12-21",
      startTime: "23:00",
      endTime: "01:00",
    });
    expect(ok.success).toBe(true);

    const badFull = createCalendarEventSchema.safeParse({
      title: "Ca đêm",
      type: "WORK",
      isLocked: true,
      startAt: at(2026, 12, 21, 23, 0).toISOString(),
      endAt: at(2026, 12, 21, 23, 0).toISOString(),
    });
    expect(badFull.success).toBe(false);

    const equalTimes = createCalendarEventSchema.safeParse({
      title: "Trùng",
      type: "WORK",
      date: "2026-12-21",
      startTime: "18:00",
      endTime: "18:00",
    });
    expect(equalTimes.success).toBe(false);
  });

  it("resolveEventTimes resolves overnight time-only to a +1 day UTC end", () => {
    const { startAt, endAt } = resolveEventTimes(
      { date: "2026-12-21", startTime: "23:00", endTime: "01:00" },
      TZ,
    );
    expect((endAt.getTime() - startAt.getTime()) / 60000).toBe(120);
  });
});

describe("recurrence rules and exceptions (TC-12)", () => {
  const base = {
    id: "parent",
    recurrenceParentId: null as string | null,
    originalStartAt: null as Date | null,
    isExceptionCancelled: false,
    title: "Lớp CĐ",
    type: "CLASS",
    isLocked: true,
    bufferOverrideMinutes: null,
    startAt: at(2026, 12, 21, 8, 0),
    endAt: at(2026, 12, 21, 12, 0),
    recurrenceRule: "WEEKLY:MO,WE",
    status: "FIXED",
  };

  it("validates rule format", () => {
    expect(isValidRecurrenceRule("WEEKLY:MO,WE,FR")).toBe(true);
    expect(isValidRecurrenceRule("WEEKLY:")).toBe(false);
    expect(isValidRecurrenceRule("DAILY:MO")).toBe(false);
  });

  it("expands weekly occurrences and applies a moved exception + cancellation", () => {
    const windowStart = at(2026, 12, 21, 0, 0);
    const windowEnd = at(2026, 12, 28, 0, 0);
    const plain = expandRecurrence([base], windowStart, windowEnd, TZ);
    expect(plain.map((o) => o.startAt.toISOString())).toEqual([
      at(2026, 12, 21, 8, 0).toISOString(),
      at(2026, 12, 23, 8, 0).toISOString(),
    ]);

    const moved = expandRecurrence(
      [
        base,
        {
          ...base,
          id: "exc-1",
          recurrenceParentId: "parent",
          originalStartAt: at(2026, 12, 23, 8, 0),
          title: "Lớp CĐ (bù)",
          startAt: at(2026, 12, 24, 9, 0),
          endAt: at(2026, 12, 24, 11, 0),
          recurrenceRule: null,
        },
      ],
      windowStart,
      windowEnd,
      TZ,
    );
    expect(moved).toHaveLength(2);
    expect(moved[1].title).toBe("Lớp CĐ (bù)");
    expect(moved[1].startAt.toISOString()).toBe(at(2026, 12, 24, 9, 0).toISOString());
    expect(moved[1].isException).toBe(true);

    const cancelled = expandRecurrence(
      [
        base,
        {
          ...base,
          id: "exc-2",
          recurrenceParentId: "parent",
          originalStartAt: at(2026, 12, 23, 8, 0),
          isExceptionCancelled: true,
          startAt: at(2026, 12, 23, 8, 0),
          endAt: at(2026, 12, 23, 12, 0),
          recurrenceRule: null,
        },
      ],
      windowStart,
      windowEnd,
      TZ,
    );
    expect(cancelled).toHaveLength(1);
  });

  it("update schema requires occurrenceStartAt when scope=THIS", () => {
    const bad = updateCalendarEventSchema.safeParse({ scope: "THIS", title: "Đổi tên" });
    expect(bad.success).toBe(false);
    const ok = updateCalendarEventSchema.safeParse({
      scope: "THIS",
      occurrenceStartAt: at(2026, 12, 23, 8, 0).toISOString(),
      title: "Đổi tên",
    });
    expect(ok.success).toBe(true);
  });
});

describe("daily load boundary & A-14 weekly progress", () => {
  it("splits a block crossing local midnight into two local days", () => {
    const start = at(2026, 12, 21, 23, 0);
    const end = at(2026, 12, 22, 1, 0);
    expect(splitMinutesByLocalDay(start, end, TZ)).toEqual([
      { dateKey: "2026-12-21", minutes: 60 },
      { dateKey: "2026-12-22", minutes: 60 },
    ]);
  });

  it("weeklyStudyMinutes sums actual_minutes (fallback estimated) of DONE tasks within the week", () => {
    const weekStart = at(2026, 12, 21, 0, 0);
    const weekEnd = at(2026, 12, 28, 0, 0);
    const tasks = [
      { status: "DONE", completedAt: at(2026, 12, 22, 10, 0), actualMinutes: 45, estimatedMinutes: 60 },
      { status: "DONE", completedAt: at(2026, 12, 23, 10, 0), actualMinutes: null, estimatedMinutes: 60 },
      { status: "DONE", completedAt: at(2026, 12, 20, 10, 0), actualMinutes: 30, estimatedMinutes: 30 },
      { status: "TODO", completedAt: null, actualMinutes: null, estimatedMinutes: 90 },
    ];
    expect(weeklyStudyMinutes(tasks, weekStart, weekEnd)).toBe(105);
  });
});
