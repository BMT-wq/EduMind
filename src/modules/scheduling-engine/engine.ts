import {
  addLocalDays,
  localDateKey,
  parseHHMM,
  resolveOvernightTimes,
  splitMinutesByLocalDay,
  startOfLocalDay,
} from "@/shared/time";
import type {
  BusyInterval,
  EngineInput,
  EngineProfile,
  EngineResult,
  EngineTask,
  EngineWarning,
  Interval,
  PlannedBlock,
} from "./types";

const MINUTE_MS = 60_000;

function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = intervals
    .filter((i) => i.end.getTime() > i.start.getTime())
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: Interval[] = [];
  for (const cur of sorted) {
    const last = merged[merged.length - 1];
    if (last && cur.start.getTime() <= last.end.getTime()) {
      last.end = new Date(Math.max(last.end.getTime(), cur.end.getTime()));
    } else {
      merged.push({ start: new Date(cur.start.getTime()), end: new Date(cur.end.getTime()) });
    }
  }
  return merged;
}

function subtractIntervals(base: Interval[], blocked: Interval[]): Interval[] {
  let free: Interval[] = base.map((b) => ({ start: new Date(b.start), end: new Date(b.end) }));
  for (const b of mergeIntervals(blocked)) {
    const next: Interval[] = [];
    for (const slot of free) {
      if (b.end.getTime() <= slot.start.getTime() || b.start.getTime() >= slot.end.getTime()) {
        next.push(slot);
        continue;
      }
      if (b.start.getTime() > slot.start.getTime()) {
        next.push({ start: slot.start, end: new Date(b.start.getTime()) });
      }
      if (b.end.getTime() < slot.end.getTime()) {
        next.push({ start: new Date(b.end.getTime()), end: slot.end });
      }
    }
    free = next;
  }
  return free
    .filter((s) => s.end.getTime() > s.start.getTime())
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Applies transition buffer once (Bước 3) and adds local sleep windows. */
function buildBlockedIntervals(input: EngineInput): Interval[] {
  const tz = input.profile.timezone;
  const expanded: Interval[] = [];
  for (const b of input.busy) {
    if (b.buffered) {
      const before = b.bufferBeforeMinutes ?? input.profile.defaultBufferMinutes;
      const after = b.bufferAfterMinutes ?? input.profile.defaultBufferMinutes;
      expanded.push({
        start: new Date(b.start.getTime() - before * MINUTE_MS),
        end: new Date(b.end.getTime() + after * MINUTE_MS),
      });
    } else {
      expanded.push({ start: b.start, end: b.end });
    }
  }

  // Add sleep windows for every local day that can touch the planning window.
  let day = addLocalDays(startOfLocalDay(input.windowStart, tz), -1, tz);
  const lastDay = startOfLocalDay(input.windowEnd, tz);
  while (day.getTime() <= lastDay.getTime()) {
    const { start, end } = resolveOvernightTimes(
      day,
      input.profile.sleepStart,
      input.profile.sleepEnd,
      tz,
    );
    if (end.getTime() > input.windowStart.getTime() && start.getTime() < input.windowEnd.getTime()) {
      expanded.push({ start, end });
    }
    day = addLocalDays(day, 1, tz);
  }
  return mergeIntervals(expanded);
}

function hasBusyBetween(a: Date, b: Date, blocked: Interval[]): boolean {
  return blocked.some(
    (i) => i.start.getTime() < b.getTime() && i.end.getTime() > a.getTime(),
  );
}

/**
 * Dynamic contiguous-study counter across ALL tasks on the same local day.
 * Resets when a gap >= breakMinutes or any fixed/locked/sleep/buffer boundary
 * interrupts the chain.
 */
function contiguousBefore(
  cursor: Date,
  blocks: PlannedBlock[],
  blocked: Interval[],
  breakMinutes: number,
  timezone: string,
): number {
  const cursorKey = localDateKey(cursor, timezone);
  const prior = blocks
    .filter((b) => b.end.getTime() <= cursor.getTime())
    .sort((a, b) => b.end.getTime() - a.end.getTime());
  let total = 0;
  let at = cursor.getTime();
  for (const b of prior) {
    if (localDateKey(b.end, timezone) !== cursorKey) break;
    const gap = at - b.end.getTime();
    if (gap >= breakMinutes * MINUTE_MS) break;
    if (gap > 0 && hasBusyBetween(b.end, new Date(at), blocked)) break;
    total += b.minutes;
    at = b.start.getTime();
  }
  return total;
}

function nextBusyStartAfter(date: Date, blocked: Interval[]): Date | null {
  let next: Date | null = null;
  for (const i of blocked) {
    if (i.start.getTime() >= date.getTime()) {
      if (!next || i.start.getTime() < next.getTime()) next = i.start;
    }
  }
  return next;
}

function priorityRank(p: EngineTask["priority"]): number {
  return p === "HIGH" ? 3 : p === "MEDIUM" ? 2 : 1;
}

function compareTasks(a: EngineTask, b: EngineTask): number {
  const rank = priorityRank(b.priority) - priorityRank(a.priority);
  if (rank !== 0) return rank;
  const deadline = a.deadlineAt.getTime() - b.deadlineAt.getTime();
  if (deadline !== 0) return deadline;
  const duration = b.estimatedMinutes - a.estimatedMinutes;
  if (duration !== 0) return duration;
  return a.createdAt.getTime() - b.createdAt.getTime();
}

function sleepDurationMinutes(profile: EngineProfile): number {
  const start = parseHHMM(profile.sleepStart);
  const end = parseHHMM(profile.sleepEnd);
  const startMin = start.hours * 60 + start.minutes;
  const endMin = end.hours * 60 + end.minutes;
  return (endMin - startMin + 1440) % 1440;
}

function computeWarnings(
  blocks: PlannedBlock[],
  profile: EngineProfile,
  timezone: string,
  windowStart: Date,
  windowEnd: Date,
): EngineWarning[] {
  const warnings: EngineWarning[] = [];
  const minutesByDay = new Map<string, number>();
  for (const block of blocks) {
    for (const slice of splitMinutesByLocalDay(block.start, block.end, timezone)) {
      minutesByDay.set(slice.dateKey, (minutesByDay.get(slice.dateKey) ?? 0) + slice.minutes);
    }
  }
  // Only warn about days inside the planning window.
  for (const [dateKey, minutes] of minutesByDay) {
    const hours = minutes / 60;
    if (hours > 10) {
      warnings.push({
        code: "DAILY_LOAD_STRONG_WARNING",
        dateKey,
        message: `Ngày ${dateKey} có ${hours.toFixed(1)} giờ học, vượt mức khuyến nghị mạnh (10 giờ).`,
      });
    } else if (hours > 8) {
      warnings.push({
        code: "DAILY_LOAD_WARNING",
        dateKey,
        message: `Ngày ${dateKey} có ${hours.toFixed(1)} giờ học, vượt mức khuyến nghị (8 giờ).`,
      });
    }
  }
  if (windowStart.getTime() < windowEnd.getTime() && sleepDurationMinutes(profile) < 360) {
    warnings.push({
      code: "SLEEP_SHORTER_THAN_6H",
      message: "Khung ngủ đang cấu hình dưới 6 giờ.",
    });
  }
  return warnings;
}

export function planSchedule(input: EngineInput): EngineResult {
  const { profile } = input;
  const tz = profile.timezone;
  const blocked = buildBlockedIntervals(input);
  const baseFreeSlots = subtractIntervals(
    [{ start: input.windowStart, end: input.windowEnd }],
    blocked,
  );

  const sortedTasks = [...input.tasks].sort(compareTasks);
  const blocks: PlannedBlock[] = [];
  const reservedBreaks: Interval[] = [];
  const conflicts: EngineResult["conflicts"] = [];

  for (const task of sortedTasks) {
    let remaining = task.estimatedMinutes;
    if (task.deadlineAt.getTime() <= input.now.getTime()) {
      conflicts.push({
        taskId: task.id,
        unscheduledMinutes: remaining,
        reason: "Deadline đã qua.",
      });
      continue;
    }

    // Earlier tasks' blocks and scheduled breaks are unavailable to later tasks.
    const freeSlots = subtractIntervals(baseFreeSlots, [
      ...blocks.map((b) => ({ start: b.start, end: b.end })),
      ...reservedBreaks,
    ]);

    for (const slot of freeSlots) {
      let cursor = Math.max(slot.start.getTime(), input.now.getTime());
      const latestEnd = Math.min(slot.end.getTime(), task.deadlineAt.getTime());

      while (remaining > 0 && cursor < latestEnd) {
        const usable = Math.floor((latestEnd - cursor) / MINUTE_MS);
        if (usable <= 0) break;

        const contiguous = contiguousBefore(
          new Date(cursor),
          blocks,
          blocked,
          profile.breakMinutes,
          tz,
        );
        const allowed = profile.maxContinuousStudyMinutes - contiguous;

        // RESET CONTIGUOUS: not enough room for a min chunk -> insert a break,
        // reset the counter, and keep trying instead of recording a conflict.
        if (allowed < profile.minChunkMinutes && remaining >= profile.minChunkMinutes) {
          if (usable - profile.breakMinutes >= profile.minChunkMinutes) {
            const breakStart = new Date(cursor);
            cursor += profile.breakMinutes * MINUTE_MS;
            reservedBreaks.push({ start: breakStart, end: new Date(cursor) });
            continue;
          }
          break;
        }

        let planned = Math.min(remaining, allowed, usable);
        if (planned <= 0) break;

        // BALANCED SPLIT: avoid leaving a remainder smaller than minChunk.
        const leftover = remaining - planned;
        if (leftover > 0 && leftover < profile.minChunkMinutes) {
          const candidate = Math.min(
            allowed,
            usable,
            remaining - profile.minChunkMinutes,
          );
          if (candidate >= profile.minChunkMinutes) {
            planned = candidate;
          }
        }

        if (planned < profile.minChunkMinutes) {
          // A task shorter than minChunk may still be placed whole (min_chunk is for splitting larger tasks).
          const isWholeSmallTask =
            task.estimatedMinutes < profile.minChunkMinutes &&
            remaining === task.estimatedMinutes &&
            planned === remaining &&
            !blocks.some((b) => b.taskId === task.id);
          if (!isWholeSmallTask) {
            // Try the next free slot; conflict is only recorded after all slots.
            break;
          }
        }

        const start = new Date(cursor);
        const end = new Date(cursor + planned * MINUTE_MS);
        blocks.push({ taskId: task.id, start, end, minutes: planned, origin: "ENGINE" });
        remaining -= planned;
        cursor = end.getTime();
      }

      if (remaining <= 0) break;
    }

    // Merge a tiny remainder (< minChunk) into the task's last block if safe.
    if (remaining > 0 && remaining < profile.minChunkMinutes) {
      let lastIndex = -1;
      for (let i = blocks.length - 1; i >= 0; i -= 1) {
        if (blocks[i].taskId === task.id) {
          lastIndex = i;
          break;
        }
      }
      if (lastIndex >= 0) {
        const last = blocks[lastIndex];
        const extendedEnd = new Date(last.end.getTime() + remaining * MINUTE_MS);
        const nextBusy = nextBusyStartAfter(last.end, blocked);
        const withinMax =
          last.minutes + remaining <= profile.maxContinuousStudyMinutes;
        const beforeDeadline = extendedEnd.getTime() <= task.deadlineAt.getTime();
        const beforeBusy = !nextBusy || extendedEnd.getTime() <= nextBusy.getTime();
        if (withinMax && beforeDeadline && beforeBusy) {
          blocks[lastIndex] = {
            ...last,
            end: extendedEnd,
            minutes: last.minutes + remaining,
          };
          remaining = 0;
        }
      }
    }

    if (remaining > 0) {
      conflicts.push({
        taskId: task.id,
        unscheduledMinutes: remaining,
        reason: "Không còn slot hợp lệ trước deadline.",
      });
    }
  }

  const warnings = computeWarnings(blocks, profile, tz, input.windowStart, input.windowEnd);
  return { blocks, conflicts, warnings };
}

export const schedulingEngine = { planSchedule };
