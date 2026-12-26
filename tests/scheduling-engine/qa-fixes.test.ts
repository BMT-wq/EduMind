import { describe, expect, it } from "vitest";
import { planSchedule } from "@/modules/scheduling-engine/engine";
import { expandRecurrence, type CalendarEventLike } from "@/modules/calendar/recurrence";
import type { EngineProfile, EngineTask } from "@/modules/scheduling-engine/types";
import { fromLocalParts } from "@/shared/time";

const TZ = "Asia/Ho_Chi_Minh";
const at = (day: number, h: number, m = 0) =>
  fromLocalParts({ year: 2026, month: 11, day, hours: h, minutes: m }, TZ);

const profile: EngineProfile = {
  timezone: TZ,
  sleepStart: "23:00",
  sleepEnd: "06:00",
  defaultBufferMinutes: 15,
  maxContinuousStudyMinutes: 90,
  breakMinutes: 10,
  minChunkMinutes: 30,
};

const task = (id: string, estimatedMinutes: number, priority: EngineTask["priority"]): EngineTask => ({
  id,
  title: id,
  deadlineAt: at(21, 23, 0),
  estimatedMinutes,
  priority,
  createdAt: at(20, 12, 0),
});

const overlaps = (aS: Date, aE: Date, bS: Date, bE: Date) =>
  aS.getTime() < bE.getTime() && aE.getTime() > bS.getTime();

describe("QA EM-QA-002 Sprint 1 regressions", () => {
  it("BUG-01: a short low-priority task never overlaps an earlier block", () => {
    const result = planSchedule({
      now: at(21, 6, 0),
      windowStart: at(21, 6, 0),
      windowEnd: at(21, 23, 0),
      busy: [],
      profile,
      tasks: [task("A", 100, "HIGH"), task("B", 15, "LOW")],
    });

    expect(result.conflicts).toEqual([]);
    expect(result.blocks.reduce((sum, b) => sum + b.minutes, 0)).toBe(115);
    for (let i = 0; i < result.blocks.length; i += 1) {
      for (let j = i + 1; j < result.blocks.length; j += 1) {
        expect(
          overlaps(result.blocks[i].start, result.blocks[i].end, result.blocks[j].start, result.blocks[j].end),
        ).toBe(false);
      }
    }
  });

  it("BUG-02: never fills a scheduled break, so continuous study stays within max", () => {
    const result = planSchedule({
      now: at(21, 6, 0),
      windowStart: at(21, 6, 0),
      windowEnd: at(21, 12, 0),
      busy: [],
      profile: { ...profile, sleepStart: "00:00", sleepEnd: "06:00" },
      tasks: [task("A", 70, "HIGH"), task("B", 60, "MEDIUM"), task("C", 10, "LOW")],
    });

    expect(result.conflicts).toEqual([]);
    expect(result.blocks.reduce((sum, b) => sum + b.minutes, 0)).toBe(140);
    const sorted = [...result.blocks].sort((a, b) => a.start.getTime() - b.start.getTime());
    let run = 0;
    let maxRun = 0;
    let prevEnd: Date | null = null;
    for (const block of sorted) {
      if (prevEnd && block.start.getTime() - prevEnd.getTime() >= profile.breakMinutes * 60000) run = 0;
      run += block.minutes;
      maxRun = Math.max(maxRun, run);
      prevEnd = block.end;
    }
    expect(maxRun).toBeLessThanOrEqual(profile.maxContinuousStudyMinutes);
  });

  it("BUG-03: recurrence exceptions moved across week boundaries affect the right window", () => {
    const parent: CalendarEventLike = {
      id: "parent",
      recurrenceParentId: null,
      originalStartAt: null,
      isExceptionCancelled: false,
      title: "Lớp lặp",
      type: "CLASS",
      isLocked: true,
      bufferOverrideMinutes: null,
      startAt: at(14, 8, 0),
      endAt: at(14, 10, 0),
      recurrenceRule: "WEEKLY:MO",
      status: "FIXED",
    };
    const windowStart = at(21, 0, 0);
    const windowEnd = at(28, 0, 0);

    const movedOut: CalendarEventLike = {
      ...parent,
      id: "moved-out",
      recurrenceParentId: "parent",
      originalStartAt: at(21, 8, 0),
      startAt: at(28, 8, 0),
      endAt: at(28, 10, 0),
      recurrenceRule: null,
    };
    expect(expandRecurrence([parent, movedOut], windowStart, windowEnd, TZ)).toEqual([]);

    const movedIn: CalendarEventLike = {
      ...parent,
      id: "moved-in",
      recurrenceParentId: "parent",
      originalStartAt: at(14, 8, 0),
      startAt: at(22, 14, 0),
      endAt: at(22, 16, 0),
      recurrenceRule: null,
    };
    const starts = expandRecurrence([parent, movedIn], windowStart, windowEnd, TZ).map((o) =>
      o.startAt.getTime(),
    );
    expect(starts).toContain(at(22, 14, 0).getTime());
  });
});

describe("BUG-REC-ARCHIVED-01 archived recurrence exception", () => {
  const parent: CalendarEventLike = {
    id: "parent",
    recurrenceParentId: null,
    originalStartAt: null,
    isExceptionCancelled: false,
    title: "Lớp lặp",
    type: "CLASS",
    isLocked: true,
    bufferOverrideMinutes: null,
    startAt: at(14, 8, 0),
    endAt: at(14, 10, 0),
    recurrenceRule: "WEEKLY:MO",
    status: "FIXED",
  };
  const exception = (overrides: Partial<CalendarEventLike>): CalendarEventLike => ({
    ...parent,
    id: "exc",
    recurrenceParentId: "parent",
    originalStartAt: at(21, 8, 0),
    startAt: at(21, 8, 0),
    endAt: at(21, 10, 0),
    recurrenceRule: null,
    ...overrides,
  });
  const expandForWeek = (events: CalendarEventLike[]) =>
    expandRecurrence(events, at(21, 0, 0), at(28, 0, 0), TZ);

  it("A: moved exception replaces the original occurrence", () => {
    const result = expandForWeek([
      parent,
      exception({ id: "moved", startAt: at(21, 14, 0), endAt: at(21, 16, 0) }),
    ]);
    expect(result.map((o) => o.sourceEventId)).toEqual(["moved"]);
    expect(result[0].startAt.getTime()).toBe(at(21, 14, 0).getTime());
  });

  it("B: cancelled exception hides the original occurrence and emits nothing", () => {
    expect(expandForWeek([parent, exception({ isExceptionCancelled: true })])).toEqual([]);
  });

  it("C: ARCHIVED exception restores the original occurrence and is not emitted", () => {
    const result = expandForWeek([parent, exception({ id: "archived", status: "ARCHIVED" })]);
    expect(result).toHaveLength(1);
    expect(result[0].sourceEventId).toBe("parent");
    expect(result[0].startAt.getTime()).toBe(at(21, 8, 0).getTime());
    expect(result[0].isException).toBe(false);
  });

  it("D: moved exception outside the recurrence window suppresses the original", () => {
    const result = expandForWeek([
      parent,
      exception({ id: "moved-out", startAt: at(28, 8, 0), endAt: at(28, 10, 0) }),
    ]);
    expect(result).toEqual([]);
  });

  it("E: other weekly occurrences are unaffected", () => {
    const result = expandRecurrence(
      [parent, exception({ id: "moved", startAt: at(21, 14, 0), endAt: at(21, 16, 0) })],
      at(14, 0, 0),
      at(28, 0, 0),
      TZ,
    );
    expect(result.map((o) => [o.sourceEventId, o.startAt.getTime()])).toEqual([
      ["parent", at(14, 8, 0).getTime()],
      ["moved", at(21, 14, 0).getTime()],
    ]);
  });
});
