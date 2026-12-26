import { TZDate } from "@date-fns/tz";
import { addLocalDays, fromLocalParts, startOfLocalDay, toLocalParts } from "@/shared/time";

export interface CalendarEventLike {
  id: string;
  recurrenceParentId: string | null;
  originalStartAt: Date | null;
  isExceptionCancelled: boolean;
  title: string;
  type: string;
  isLocked: boolean;
  bufferOverrideMinutes: number | null;
  startAt: Date;
  endAt: Date;
  recurrenceRule: string | null;
  status: string;
}

export interface EffectiveOccurrence {
  sourceEventId: string;
  parentEventId: string;
  title: string;
  type: string;
  isLocked: boolean;
  status: string;
  bufferOverrideMinutes: number | null;
  startAt: Date;
  endAt: Date;
  isException: boolean;
}

const DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
const RULE_RE = /^WEEKLY:((?:SU|MO|TU|WE|TH|FR|SA)(?:,(?:SU|MO|TU|WE|TH|FR|SA))*)$/;

export function isValidRecurrenceRule(rule: string): boolean {
  return RULE_RE.test(rule);
}

export function parseWeeklyDays(rule: string): Set<number> {
  const match = RULE_RE.exec(rule);
  if (!match) return new Set();
  return new Set(match[1].split(",").map((code) => DAY_CODES.indexOf(code as (typeof DAY_CODES)[number])));
}

/**
 * Expands effective FIXED/LOCKED occurrences inside [windowStart, windowEnd).
 * Exceptions (recurrenceParentId + originalStartAt) replace or cancel a single
 * parent occurrence; ARCHIVED events are ignored.
 */
export function expandRecurrence(
  events: CalendarEventLike[],
  windowStart: Date,
  windowEnd: Date,
  timezone: string,
): EffectiveOccurrence[] {
  const parents = events.filter((e) => e.recurrenceParentId === null && e.status !== "ARCHIVED");
  const parentById = new Map(parents.map((p) => [p.id, p]));
  const exceptions = new Map<string, CalendarEventLike>();
  for (const e of events) {
    if (
      e.recurrenceParentId &&
      e.originalStartAt &&
      (e.status !== "ARCHIVED" || e.isExceptionCancelled)
    ) {
      exceptions.set(`${e.recurrenceParentId}|${e.originalStartAt.getTime()}`, e);
    }
  }

  const result: EffectiveOccurrence[] = [];
  const overlapsWindow = (start: Date, end: Date) =>
    end.getTime() > windowStart.getTime() && start.getTime() < windowEnd.getTime();
  const pushException = (exception: CalendarEventLike, parentId: string) => {
    if (exception.status === "ARCHIVED" || exception.isExceptionCancelled) return;
    if (!overlapsWindow(exception.startAt, exception.endAt)) return;
    result.push({
      sourceEventId: exception.id,
      parentEventId: parentId,
      title: exception.title,
      type: exception.type,
      isLocked: exception.isLocked,
      status: exception.status,
      bufferOverrideMinutes: exception.bufferOverrideMinutes,
      startAt: exception.startAt,
      endAt: exception.endAt,
      isException: true,
    });
  };

  for (const parent of parents) {
    const durationMs = parent.endAt.getTime() - parent.startAt.getTime();
    if (!parent.recurrenceRule) {
      if (overlapsWindow(parent.startAt, parent.endAt)) {
        result.push({
          sourceEventId: parent.id,
          parentEventId: parent.id,
          title: parent.title,
          type: parent.type,
          isLocked: parent.isLocked,
          status: parent.status,
          bufferOverrideMinutes: parent.bufferOverrideMinutes,
          startAt: parent.startAt,
          endAt: parent.endAt,
          isException: false,
        });
      }
      continue;
    }

    const days = parseWeeklyDays(parent.recurrenceRule);
    if (days.size === 0) continue;
    const startParts = toLocalParts(parent.startAt, timezone);
    let day = addLocalDays(startOfLocalDay(windowStart, timezone), -1, timezone);
    const lastDay = startOfLocalDay(windowEnd, timezone);
    while (day.getTime() <= lastDay.getTime()) {
      const dp = toLocalParts(day, timezone);
      const weekday = new TZDate(dp.year, dp.month, dp.day, 12, 0, 0, timezone).getDay();
      if (days.has(weekday)) {
        const occStart = fromLocalParts(
          { ...dp, hours: startParts.hours, minutes: startParts.minutes },
          timezone,
        );
        if (occStart.getTime() >= parent.startAt.getTime()) {
          const occEnd = new Date(occStart.getTime() + durationMs);
          if (overlapsWindow(occStart, occEnd)) {
            const exception = exceptions.get(`${parent.id}|${occStart.getTime()}`);
            if (!exception) {
              result.push({
                sourceEventId: parent.id,
                parentEventId: parent.id,
                title: parent.title,
                type: parent.type,
                isLocked: parent.isLocked,
                status: parent.status,
                bufferOverrideMinutes: parent.bufferOverrideMinutes,
                startAt: occStart,
                endAt: occEnd,
                isException: false,
              });
            }
          }
        }
      }
      day = addLocalDays(day, 1, timezone);
    }
  }

  // Exceptions are emitted by their actual moved time, even if their original
  // occurrence was outside this window.
  for (const exception of exceptions.values()) {
    const parent = exception.recurrenceParentId
      ? parentById.get(exception.recurrenceParentId)
      : undefined;
    if (!parent || !parent.recurrenceRule) continue;
    pushException(exception, parent.id);
  }

  return result.sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
}
