import { redirect } from "next/navigation";
import { TZDate } from "@date-fns/tz";
import { getCurrentUser } from "@/modules/auth/session";
import { getOrCreateProfile } from "@/modules/profile/service";
import { getWeeklyProgress, listTasks } from "@/modules/tasks/service";
import { listCalendarEvents } from "@/modules/calendar/service";
import { expandRecurrence } from "@/modules/calendar/recurrence";
import { addLocalDays, localDateKey, startOfLocalWeek, toLocalParts } from "@/shared/time";
import { Workspace } from "@/components/workspace";

export const dynamic = "force-dynamic";

const DAY_LABELS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const profile = await getOrCreateProfile(user.id);
  const tz = profile.timezone;
  const now = new Date();
  const weekStart = startOfLocalWeek(now, tz);
  const weekEnd = addLocalDays(weekStart, 7, tz);

  const [tasks, events, progress] = await Promise.all([
    listTasks(user.id),
    listCalendarEvents(user.id),
    getWeeklyProgress(user.id, tz, now),
  ]);

  const occurrences = expandRecurrence(
    events.map((e) => ({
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
    })),
    weekStart,
    weekEnd,
    tz,
  ).map((o) => ({
    title: o.title,
    type: o.type,
    isLocked: o.isLocked,
    startAt: o.startAt.toISOString(),
    endAt: o.endAt.toISOString(),
  }));

  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addLocalDays(weekStart, i, tz);
    const p = toLocalParts(date, tz);
    const weekday = new TZDate(date.getTime(), tz).getDay();
    return {
      dateKey: localDateKey(date, tz),
      label: `${DAY_LABELS[weekday]} ${String(p.day).padStart(2, "0")}/${String(p.month + 1).padStart(2, "0")}`,
    };
  });

  return (
    <Workspace
      user={user}
      timezone={tz}
      weekLabel={`${localDateKey(weekStart, tz)} → ${localDateKey(addLocalDays(weekEnd, -1, tz), tz)}`}
      days={days}
      progressMinutes={progress.minutes}
      profile={{
        displayName: profile.displayName ?? "",
        timezone: profile.timezone,
        sleepStart: profile.sleepStart,
        sleepEnd: profile.sleepEnd,
        defaultBufferMinutes: profile.defaultBufferMinutes,
        maxContinuousStudyMinutes: profile.maxContinuousStudyMinutes,
        breakMinutes: profile.breakMinutes,
        minChunkMinutes: profile.minChunkMinutes,
        maxTaskMinutes: profile.maxTaskMinutes,
        dailyLoadWarningHours: profile.dailyLoadWarningHours,
        dailyLoadStrongWarningHours: profile.dailyLoadStrongWarningHours,
        goals: profile.goals ?? "",
      }}
      tasks={tasks.map((t) => ({
        id: t.id,
        title: t.title,
        subject: t.subject ?? "",
        deadlineAt: t.deadlineAt.toISOString(),
        estimatedMinutes: t.estimatedMinutes,
        priority: t.priority,
        status: t.status,
        actualMinutes: t.actualMinutes,
      }))}
      events={events.map((e) => ({
        id: e.id,
        title: e.title,
        type: e.type,
        isLocked: e.isLocked,
        status: e.status,
        startAt: e.startAt.toISOString(),
        endAt: e.endAt.toISOString(),
        recurrenceRule: e.recurrenceRule,
        bufferOverrideMinutes: e.bufferOverrideMinutes,
        isRecurringParent: Boolean(e.recurrenceRule) && !e.recurrenceParentId,
      }))}
      occurrences={occurrences}
    />
  );
}
