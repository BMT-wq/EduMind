import { describe, expect, it } from "vitest";
import { planSchedule } from "@/modules/scheduling-engine/engine";
import type { BusyInterval, EngineInput, EngineProfile, EngineTask } from "@/modules/scheduling-engine/types";
import { fromLocalParts } from "@/shared/time";

const TZ = "Asia/Ho_Chi_Minh";
const at = (day: number, h: number, m = 0) =>
  fromLocalParts({ year: 2026, month: 11, day, hours: h, minutes: m }, TZ);

const defaultProfile: EngineProfile = {
  timezone: TZ,
  sleepStart: "23:00",
  sleepEnd: "06:00",
  defaultBufferMinutes: 15,
  maxContinuousStudyMinutes: 90,
  breakMinutes: 10,
  minChunkMinutes: 30,
};

function task(partial: Partial<EngineTask> & { id: string }): EngineTask {
  return {
    title: partial.id,
    deadlineAt: at(21, 23, 0),
    estimatedMinutes: 60,
    priority: "MEDIUM",
    createdAt: at(20, 12, 0),
    ...partial,
  };
}

function makeInput(overrides: Partial<EngineInput> = {}): EngineInput {
  return {
    now: at(21, 6, 0),
    windowStart: at(21, 6, 0),
    windowEnd: at(21, 23, 0),
    tasks: [],
    busy: [],
    profile: defaultProfile,
    ...overrides,
  };
}

function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) {
  return aStart.getTime() < bEnd.getTime() && aEnd.getTime() > bStart.getTime();
}

function assertNoOverlapWithBusy(input: EngineInput, busy: BusyInterval[]) {
  for (const b of busy) {
    const before = b.bufferBeforeMinutes ?? input.profile.defaultBufferMinutes;
    const after = b.bufferAfterMinutes ?? input.profile.defaultBufferMinutes;
    const bStart = new Date(b.start.getTime() - before * 60000);
    const bEnd = new Date(b.end.getTime() + after * 60000);
    for (const block of planSchedule(input).blocks) {
      expect(overlaps(block.start, block.end, bStart, bEnd)).toBe(false);
    }
  }
}

describe("Scheduling Engine — hard constraints", () => {
  it("TC-01: never overlaps FIXED/LOCKED events (including transition buffer) and finishes all work when slots exist", () => {
    const fixed: BusyInterval = { start: at(21, 8, 0), end: at(21, 10, 0), buffered: true };
    const input = makeInput({
      tasks: [task({ id: "python", estimatedMinutes: 120, priority: "HIGH", deadlineAt: at(21, 23, 0) })],
      busy: [fixed],
    });
    const result = planSchedule(input);
    expect(result.conflicts).toEqual([]);
    expect(result.blocks.reduce((s, b) => s + b.minutes, 0)).toBe(120);
    for (const block of result.blocks) {
      expect(overlaps(block.start, block.end, at(21, 7, 45), at(21, 10, 15))).toBe(false);
    }
    assertNoOverlapWithBusy(input, [fixed]);
  });

  it("TC-02: orders by priority then deadline; lower priority moves after higher priority", () => {
    const input = makeInput({
      tasks: [
        task({ id: "toan", estimatedMinutes: 60, priority: "LOW", deadlineAt: at(21, 22, 0), createdAt: at(20, 8, 0) }),
        task({ id: "python", estimatedMinutes: 60, priority: "HIGH", deadlineAt: at(21, 21, 0), createdAt: at(20, 9, 0) }),
        task({ id: "csdl", estimatedMinutes: 60, priority: "MEDIUM", deadlineAt: at(21, 20, 0), createdAt: at(20, 10, 0) }),
      ],
    });
    const result = planSchedule(input);
    const firstBlockByTask = (id: string) =>
      result.blocks.filter((b) => b.taskId === id).sort((a, b) => a.start.getTime() - b.start.getTime())[0];
    expect(firstBlockByTask("python").start.getTime()).toBeLessThan(firstBlockByTask("csdl").start.getTime());
    expect(firstBlockByTask("csdl").start.getTime()).toBeLessThan(firstBlockByTask("toan").start.getTime());
    expect(result.conflicts).toEqual([]);
  });

  it("TC-03: keeps the 15p buffer invariant — 75p slot with 80p task splits/rejects, never shrinks buffer", () => {
    const fixed: BusyInterval = { start: at(21, 10, 0), end: at(21, 11, 0), buffered: true };
    const input = makeInput({
      now: at(21, 8, 30),
      windowStart: at(21, 8, 30),
      windowEnd: at(21, 10, 0),
      busy: [fixed],
      tasks: [task({ id: "big", estimatedMinutes: 80, deadlineAt: at(21, 10, 0) })],
    });
    const result = planSchedule(input);
    for (const block of result.blocks) {
      expect(block.end.getTime()).toBeLessThanOrEqual(at(21, 9, 45).getTime());
      expect(block.minutes).toBeGreaterThanOrEqual(30);
    }
    const placed = result.blocks.reduce((s, b) => s + b.minutes, 0);
    const unscheduled = result.conflicts.reduce((s, c) => s + c.unscheduledMinutes, 0);
    expect(placed + unscheduled).toBe(80);
    expect(placed).toBe(50);
    expect(unscheduled).toBe(30);
  });

  it("TC-04: never exceeds max continuous study (90p) and inserts 10p break between chunks", () => {
    const result = planSchedule(
      makeInput({ tasks: [task({ id: "big", estimatedMinutes: 200, deadlineAt: at(21, 23, 0) })] }),
    );
    expect(result.conflicts).toEqual([]);
    expect(result.blocks.reduce((s, b) => s + b.minutes, 0)).toBe(200);
    for (const block of result.blocks) expect(block.minutes).toBeLessThanOrEqual(90);
    for (let i = 1; i < result.blocks.length; i += 1) {
      const gap = result.blocks[i].start.getTime() - result.blocks[i - 1].end.getTime();
      expect(gap).toBeGreaterThanOrEqual(10 * 60000);
    }
  });

  it("TC-06: tight-but-future deadline still yields a partial draft + conflict, never drops the task", () => {
    const result = planSchedule(
      makeInput({
        now: at(21, 8, 0),
        windowStart: at(21, 8, 0),
        tasks: [task({ id: "tight", estimatedMinutes: 120, deadlineAt: at(21, 8, 30) })],
      }),
    );
    expect(result.blocks.reduce((s, b) => s + b.minutes, 0)).toBe(30);
    expect(result.conflicts).toEqual([
      { taskId: "tight", unscheduledMinutes: 90, reason: expect.any(String) },
    ]);
    for (const block of result.blocks) {
      expect(block.end.getTime()).toBeLessThanOrEqual(at(21, 8, 30).getTime());
    }
  });

  it("respects deadline strictly and reports the unscheduled remainder", () => {
    const result = planSchedule(
      makeInput({
        tasks: [task({ id: "t", estimatedMinutes: 150, deadlineAt: at(21, 8, 0) })],
      }),
    );
    for (const block of result.blocks) {
      expect(block.end.getTime()).toBeLessThanOrEqual(at(21, 8, 0).getTime());
    }
    const placed = result.blocks.reduce((s, b) => s + b.minutes, 0);
    const unscheduled = result.conflicts.reduce((s, c) => s + c.unscheduledMinutes, 0);
    expect(placed + unscheduled).toBe(150);
    expect(unscheduled).toBeGreaterThan(0);
  });

  it("TC-18: honours per-event buffer_override_minutes", () => {
    const fixed: BusyInterval = {
      start: at(21, 10, 0),
      end: at(21, 11, 0),
      buffered: true,
      bufferBeforeMinutes: 30,
      bufferAfterMinutes: 30,
    };
    const input = makeInput({
      now: at(21, 8, 45),
      windowStart: at(21, 8, 45),
      windowEnd: at(21, 13, 0),
      busy: [fixed],
      tasks: [task({ id: "t", estimatedMinutes: 60, deadlineAt: at(21, 13, 0) })],
    });
    const result = planSchedule(input);
    for (const block of result.blocks) {
      expect(overlaps(block.start, block.end, at(21, 9, 30), at(21, 11, 30))).toBe(false);
    }
    expect(result.conflicts).toEqual([]);
    expect(result.blocks.reduce((s, b) => s + b.minutes, 0)).toBe(60);
  });
});

describe("Scheduling Engine — sleep, daily load, balanced split", () => {
  it("TC-08/TC-10: never places blocks into the effective sleep window; overflow becomes conflict", () => {
    const input = makeInput({
      now: at(21, 21, 0),
      windowStart: at(21, 21, 0),
      windowEnd: at(22, 7, 0),
      tasks: [task({ id: "night", estimatedMinutes: 240, deadlineAt: at(22, 7, 0) })],
    });
    const result = planSchedule(input);
    for (const block of result.blocks) {
      expect(overlaps(block.start, block.end, at(21, 23, 0), at(22, 6, 0))).toBe(false);
    }
    const placed = result.blocks.reduce((s, b) => s + b.minutes, 0);
    const unscheduled = result.conflicts.reduce((s, c) => s + c.unscheduledMinutes, 0);
    expect(placed + unscheduled).toBe(240);
    expect(unscheduled).toBeGreaterThan(0);
  });

  it("warns when configured sleep is shorter than 6h", () => {
    const result = planSchedule(
      makeInput({
        profile: { ...defaultProfile, sleepStart: "23:00", sleepEnd: "04:00" },
        tasks: [task({ id: "t", estimatedMinutes: 60 })],
      }),
    );
    expect(result.warnings.some((w) => w.code === "SLEEP_SHORTER_THAN_6H")).toBe(true);
  });

  it("TC-09: warns above 8h/day and strongly above 10h/day (local day boundary)", () => {
    const nineHours = [0, 1, 2].map((i) =>
      task({ id: `t${i}`, estimatedMinutes: 180, deadlineAt: at(21, 23, 59), createdAt: at(20, 8 + i, 0) }),
    );
    const r1 = planSchedule(
      makeInput({
        now: at(21, 6, 0),
        windowStart: at(21, 6, 0),
        windowEnd: at(21, 23, 59),
        profile: { ...defaultProfile, sleepStart: "00:00", sleepEnd: "06:00" },
        tasks: nineHours,
      }),
    );
    expect(r1.conflicts).toEqual([]);
    expect(r1.warnings.map((w) => w.code)).toEqual(["DAILY_LOAD_WARNING"]);
    expect(r1.warnings[0].dateKey).toBe("2026-12-21");
    expect(r1.warnings[0].message).toContain("9.0 giờ");

    const elevenAndHalfHours = [
      ...nineHours,
      task({ id: "t3", estimatedMinutes: 150, deadlineAt: at(21, 23, 59), createdAt: at(20, 11, 0) }),
    ];
    const r2 = planSchedule(
      makeInput({
        now: at(21, 6, 0),
        windowStart: at(21, 6, 0),
        windowEnd: at(21, 23, 59),
        profile: { ...defaultProfile, sleepStart: "00:00", sleepEnd: "06:00" },
        tasks: elevenAndHalfHours,
      }),
    );
    expect(r2.conflicts).toEqual([]);
    expect(r2.warnings.map((w) => w.code)).toEqual(["DAILY_LOAD_STRONG_WARNING"]);
    expect(r2.warnings[0].message).toContain("11.5 giờ");
  });

  it("TC-20: balanced split (70p with 50p allowed -> 40+30, no chunk below min 30p)", () => {
    const input = makeInput({
      tasks: [
        task({ id: "a", estimatedMinutes: 40, priority: "HIGH", deadlineAt: at(21, 23, 0) }),
        task({ id: "b", estimatedMinutes: 70, priority: "MEDIUM", deadlineAt: at(21, 23, 0) }),
      ],
    });
    const result = planSchedule(input);
    const bBlocks = result.blocks
      .filter((b) => b.taskId === "b")
      .sort((x, y) => x.start.getTime() - y.start.getTime());
    expect(bBlocks.map((b) => b.minutes)).toEqual([40, 30]);
    for (const block of result.blocks) expect(block.minutes).toBeGreaterThanOrEqual(30);
    expect(result.conflicts).toEqual([]);
  });

  it("does not emit unnecessary breaks when the task ends early", () => {
    const result = planSchedule(
      makeInput({ tasks: [task({ id: "short", estimatedMinutes: 60 })] }),
    );
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0].minutes).toBe(60);
  });

  it("is deterministic and does not mutate input", () => {
    const input = makeInput({
      tasks: [task({ id: "a", estimatedMinutes: 200, priority: "HIGH" })],
    });
    const first = planSchedule(input);
    const second = planSchedule(input);
    expect(second.blocks.map((b) => [b.taskId, b.start.toISOString(), b.end.toISOString()])).toEqual(
      first.blocks.map((b) => [b.taskId, b.start.toISOString(), b.end.toISOString()]),
    );
  });
});
