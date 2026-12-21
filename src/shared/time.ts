import { TZDate } from "@date-fns/tz";

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidHHMM(value: string): boolean {
  return HHMM_RE.test(value);
}

export function parseHHMM(value: string): { hours: number; minutes: number } {
  const match = HHMM_RE.exec(value);
  if (!match) throw new Error(`Giờ không hợp lệ (cần HH:mm): ${value}`);
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

export interface LocalParts {
  year: number;
  month: number; // 0-based, like Date
  day: number;
  hours: number;
  minutes: number;
}

/** Reads the wall-clock parts of an instant in the given IANA timezone. */
export function toLocalParts(date: Date, timezone: string): LocalParts {
  const zoned = new TZDate(date.getTime(), timezone);
  return {
    year: zoned.getFullYear(),
    month: zoned.getMonth(),
    day: zoned.getDate(),
    hours: zoned.getHours(),
    minutes: zoned.getMinutes(),
  };
}

/** Builds an instant from wall-clock parts in the given timezone. */
export function fromLocalParts(parts: LocalParts, timezone: string): Date {
  const zoned = new TZDate(
    parts.year,
    parts.month,
    parts.day,
    parts.hours,
    parts.minutes,
    0,
    0,
    timezone,
  );
  return new Date(zoned.getTime());
}

/** "YYYY-MM-DD" key in the user's local timezone (the day-boundary rule). */
export function localDateKey(date: Date, timezone: string): string {
  const p = toLocalParts(date, timezone);
  return `${p.year}-${String(p.month + 1).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function startOfLocalDay(date: Date, timezone: string): Date {
  const p = toLocalParts(date, timezone);
  return fromLocalParts({ ...p, hours: 0, minutes: 0 }, timezone);
}

export function addLocalDays(date: Date, days: number, timezone: string): Date {
  const p = toLocalParts(date, timezone);
  return fromLocalParts({ ...p, day: p.day + days }, timezone);
}

/** Combines a local date (wall-clock date) with an "HH:mm" time in a timezone. */
export function combineLocal(date: Date, hhmm: string, timezone: string): Date {
  const p = toLocalParts(date, timezone);
  const t = parseHHMM(hhmm);
  return fromLocalParts({ ...p, hours: t.hours, minutes: t.minutes }, timezone);
}

/**
 * Resolves a time-only event. If end <= start it crosses midnight (+1 day).
 * Throws when start == end (invalid) — matching the spec's boundary rule.
 */
export function resolveOvernightTimes(
  date: Date,
  startTime: string,
  endTime: string,
  timezone: string,
): { start: Date; end: Date } {
  if (startTime === endTime) {
    throw new Error("Giờ bắt đầu và kết thúc không được trùng nhau.");
  }
  const start = combineLocal(date, startTime, timezone);
  let end = combineLocal(date, endTime, timezone);
  if (end.getTime() <= start.getTime()) {
    end = addLocalDays(end, 1, timezone);
  }
  return { start, end };
}

export function minutesBetween(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / 60_000);
}

/** Monday 00:00 local time for the week containing `date`. */
export function startOfLocalWeek(date: Date, timezone: string): Date {
  const localDay = startOfLocalDay(date, timezone);
  const dow = new TZDate(localDay.getTime(), timezone).getDay(); // 0=Sun..6=Sat
  const daysSinceMonday = (dow + 6) % 7;
  return addLocalDays(localDay, -daysSinceMonday, timezone);
}

/** Splits an interval into per-local-day minutes (used for daily load). */
export function splitMinutesByLocalDay(
  start: Date,
  end: Date,
  timezone: string,
): Array<{ dateKey: string; minutes: number }> {
  const result: Array<{ dateKey: string; minutes: number }> = [];
  let cursor = start;
  while (cursor.getTime() < end.getTime()) {
    const nextDayStart = addLocalDays(startOfLocalDay(cursor, timezone), 1, timezone);
    const sliceEnd = new Date(Math.min(end.getTime(), nextDayStart.getTime()));
    const minutes = minutesBetween(cursor, sliceEnd);
    if (minutes > 0) result.push({ dateKey: localDateKey(cursor, timezone), minutes });
    cursor = sliceEnd;
  }
  return result;
}
