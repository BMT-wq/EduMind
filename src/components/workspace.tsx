"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { localDateKey } from "@/shared/time";

type TaskDto = {
  id: string;
  title: string;
  subject: string;
  deadlineAt: string;
  estimatedMinutes: number;
  priority: "LOW" | "MEDIUM" | "HIGH";
  status: "TODO" | "IN_PROGRESS" | "DONE" | "ARCHIVED";
  actualMinutes: number | null;
};

type EventDto = {
  id: string;
  title: string;
  type: string;
  isLocked: boolean;
  status: string;
  startAt: string;
  endAt: string;
  recurrenceRule: string | null;
  bufferOverrideMinutes: number | null;
  isRecurringParent: boolean;
};

type OccurrenceDto = { title: string; type: string; isLocked: boolean; startAt: string; endAt: string };

type ProfileDto = {
  displayName: string;
  timezone: string;
  sleepStart: string;
  sleepEnd: string;
  defaultBufferMinutes: number;
  maxContinuousStudyMinutes: number;
  breakMinutes: number;
  minChunkMinutes: number;
  maxTaskMinutes: number;
  dailyLoadWarningHours: number;
  dailyLoadStrongWarningHours: number;
  goals: string;
};

type Props = {
  user: { id: string; email: string };
  timezone: string;
  weekLabel: string;
  days: Array<{ dateKey: string; label: string }>;
  progressMinutes: number;
  profile: ProfileDto;
  tasks: TaskDto[];
  events: EventDto[];
  occurrences: OccurrenceDto[];
};

const EVENT_TYPES: Array<{ value: string; label: string }> = [
  { value: "CLASS", label: "Lớp học" },
  { value: "WORK", label: "Ca làm thêm" },
  { value: "PERSONAL_FIXED", label: "Cá nhân cố định" },
  { value: "SLEEP", label: "Ngủ" },
  { value: "MEAL", label: "Bữa ăn" },
  { value: "OTHER_LOCKED", label: "Khác" },
];

const PRIORITY_LABELS: Record<string, string> = { LOW: "Thấp", MEDIUM: "Trung bình", HIGH: "Cao" };
const WEEKDAYS = [
  { code: "MO", label: "T2" },
  { code: "TU", label: "T3" },
  { code: "WE", label: "T4" },
  { code: "TH", label: "T5" },
  { code: "FR", label: "T6" },
  { code: "SA", label: "T7" },
  { code: "SU", label: "CN" },
];

async function api(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? "Có lỗi xảy ra. Vui lòng thử lại.");
  return data;
}

function formatTime(iso: string, timezone: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

function formatDateTime(iso: string, timezone: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: timezone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export function Workspace(props: Props) {
  const { user, timezone, weekLabel, days, profile, tasks, events, occurrences } = props;
  const router = useRouter();
  const [tab, setTab] = useState<"plan" | "week" | "settings">("plan");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  // Task form state
  const [taskTitle, setTaskTitle] = useState("");
  const [taskSubject, setTaskSubject] = useState("");
  const [taskDeadline, setTaskDeadline] = useState("");
  const [taskMinutes, setTaskMinutes] = useState("60");
  const [taskPriority, setTaskPriority] = useState("MEDIUM");

  // Event form state
  const [eventType, setEventType] = useState("WORK");
  const [eventTitle, setEventTitle] = useState("");
  const [eventDate, setEventDate] = useState(new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState("18:00");
  const [endTime, setEndTime] = useState("22:00");
  const [repeatWeekly, setRepeatWeekly] = useState(false);
  const [repeatDays, setRepeatDays] = useState<string[]>(["MO", "TU", "WE", "TH", "FR"]);
  const [isLocked, setIsLocked] = useState(true);
  const [bufferOverride, setBufferOverride] = useState("");

  // Settings form state
  const [settings, setSettings] = useState<ProfileDto>(profile);

  const activeTasks = useMemo(
    () => tasks.filter((t) => t.status === "TODO" || t.status === "IN_PROGRESS"),
    [tasks],
  );
  const doneTasks = useMemo(() => tasks.filter((t) => t.status === "DONE"), [tasks]);

  const occurrencesByDay = useMemo(() => {
    const map = new Map<string, OccurrenceDto[]>();
    for (const occ of occurrences) {
      const key = localDateKey(new Date(occ.startAt), timezone);
      map.set(key, [...(map.get(key) ?? []), occ]);
    }
    return map;
  }, [occurrences, timezone]);

  async function run(action: () => Promise<void>, successMessage: string) {
    setError("");
    setToast("");
    try {
      await action();
      setToast(successMessage);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Có lỗi xảy ra.");
    }
  }

  async function submitTask(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setToast("");
    if (!taskTitle.trim()) return setError("Tên nhiệm vụ chưa được điền.");
    if (!/^\d+$/.test(taskMinutes.trim())) return setError("Thời lượng phải là số nguyên từ 1 đến 2400 phút.");
    const minutes = Number(taskMinutes);
    if (minutes < 1 || minutes > 2400) return setError("Quá 2400 phút. Hãy chia nhỏ thành nhiều nhiệm vụ con.");
    const deadline = new Date(taskDeadline);
    if (Number.isNaN(deadline.getTime()) || deadline.getTime() <= Date.now()) {
      return setError("Deadline đã qua hoặc đúng giờ hiện tại, bạn hãy chọn lại thời gian phù hợp.");
    }
    await run(async () => {
      await api("/api/tasks", "POST", {
        title: taskTitle,
        subject: taskSubject || null,
        deadlineAt: deadline.toISOString(),
        estimatedMinutes: minutes,
        priority: taskPriority,
      });
      setTaskTitle("");
      setTaskSubject("");
      setTaskDeadline("");
    }, "Đã lưu nhiệm vụ");
  }

  async function submitEvent(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setToast("");
    if (!eventTitle.trim()) return setError("Tiêu đề chưa được điền.");
    if (startTime === endTime) return setError("Giờ bắt đầu và kết thúc không được trùng nhau.");
    const rule = repeatWeekly ? `WEEKLY:${repeatDays.join(",")}` : null;
    if (repeatWeekly && repeatDays.length === 0) return setError("Chọn ít nhất một ngày lặp.");
    await run(async () => {
      await api("/api/calendar-events", "POST", {
        title: eventTitle,
        type: eventType,
        isLocked,
        date: eventDate,
        startTime,
        endTime,
        recurrenceRule: rule,
        bufferOverrideMinutes: bufferOverride.trim() === "" ? null : Number(bufferOverride),
      });
      setEventTitle("");
    }, "Đã lưu lịch cố định");
  }

  async function submitSettings(e: React.FormEvent) {
    e.preventDefault();
    await run(async () => {
      await api("/api/profile", "PUT", settings);
    }, "Đã lưu cài đặt");
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <span className="text-lg font-bold text-indigo-700">EduMind</span>
            <span className="ml-2 text-sm text-slate-500">&ldquo;Hôm nay tôi nên học gì?&rdquo;</span>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-slate-600">{user.email}</span>
            <button className="btn-secondary" onClick={logout}>Đăng xuất</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            {(
              [
                ["plan", "Nhiệm vụ & Lịch cố định"],
                ["week", "Lịch tuần"],
                ["settings", "Cài đặt"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={tab === key ? "btn-primary" : "btn-secondary"}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3 text-sm text-slate-600">
            <span>
              Tuần này đã học: <strong>{((props.progressMinutes ?? 0) / 60).toFixed(1)} giờ</strong>
            </span>
            <button
              className="btn-primary"
              disabled
              title="Sprint 2 — Planner draft chưa mở trong Sprint 1"
            >
              Đề xuất lịch tối ưu (Sprint 2)
            </button>
          </div>
        </div>

        {toast && <p className="mb-3 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{toast}</p>}
        {error && <p className="mb-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        {tab === "plan" && (
          <div className="grid gap-4 md:grid-cols-2">
            <section className="card">
              <h2 className="mb-3 font-semibold">Thêm nhiệm vụ</h2>
              <form className="space-y-3" onSubmit={submitTask}>
                <div>
                  <label className="label" htmlFor="taskTitle">Tên nhiệm vụ *</label>
                  <input id="taskTitle" className="field" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="taskSubject">Môn học</label>
                  <input id="taskSubject" className="field" value={taskSubject} onChange={(e) => setTaskSubject(e.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="taskDeadline">Deadline *</label>
                  <input id="taskDeadline" className="field" type="datetime-local" value={taskDeadline} onChange={(e) => setTaskDeadline(e.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="taskMinutes">Thời lượng (phút) * (1..2400)</label>
                    <input id="taskMinutes" className="field" inputMode="numeric" value={taskMinutes} onChange={(e) => setTaskMinutes(e.target.value)} />
                  </div>
                  <div>
                    <label className="label" htmlFor="taskPriority">Ưu tiên</label>
                    <select id="taskPriority" className="field" value={taskPriority} onChange={(e) => setTaskPriority(e.target.value)}>
                      <option value="LOW">Thấp</option>
                      <option value="MEDIUM">Trung bình</option>
                      <option value="HIGH">Cao</option>
                    </select>
                  </div>
                </div>
                <button className="btn-primary">Lưu nhiệm vụ</button>
              </form>
            </section>

            <section className="card">
              <h2 className="mb-3 font-semibold">Thêm lịch cố định / khung giờ khóa</h2>
              <form className="space-y-3" onSubmit={submitEvent}>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="eventType">Loại</label>
                    <select id="eventType" className="field" value={eventType} onChange={(e) => setEventType(e.target.value)}>
                      {EVENT_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>{t.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor="eventTitle">Tiêu đề *</label>
                    <input id="eventTitle" className="field" value={eventTitle} onChange={(e) => setEventTitle(e.target.value)} />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="label" htmlFor="eventDate">Ngày</label>
                    <input id="eventDate" className="field" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
                  </div>
                  <div>
                    <label className="label" htmlFor="startTime">Bắt đầu</label>
                    <input id="startTime" className="field" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
                  </div>
                  <div>
                    <label className="label" htmlFor="endTime">Kết thúc</label>
                    <input id="endTime" className="field" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
                  </div>
                </div>
                <p className="text-xs text-slate-500">
                  Ca đêm: nếu giờ kết thúc nhỏ hơn giờ bắt đầu (vd 23:00 → 01:00), hệ thống tự hiểu +1 ngày.
                </p>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={isLocked} onChange={(e) => setIsLocked(e.target.checked)} />
                  Khóa (AI không xếp đè)
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={repeatWeekly} onChange={(e) => setRepeatWeekly(e.target.checked)} />
                  Lặp lại hàng tuần
                </label>
                {repeatWeekly && (
                  <div className="flex flex-wrap gap-2">
                    {WEEKDAYS.map((d) => (
                      <label key={d.code} className="flex items-center gap-1 text-sm">
                        <input
                          type="checkbox"
                          checked={repeatDays.includes(d.code)}
                          onChange={(e) =>
                            setRepeatDays((prev) =>
                              e.target.checked ? [...prev, d.code] : prev.filter((x) => x !== d.code),
                            )
                          }
                        />
                        {d.label}
                      </label>
                    ))}
                  </div>
                )}
                <div>
                  <label className="label" htmlFor="bufferOverride">Đệm riêng (phút, tùy chọn — trống = mặc định 15p)</label>
                  <input id="bufferOverride" className="field" inputMode="numeric" value={bufferOverride} onChange={(e) => setBufferOverride(e.target.value)} />
                </div>
                <button className="btn-primary">Lưu lịch cố định</button>
              </form>
            </section>

            <section className="card">
              <h2 className="mb-3 font-semibold">Danh sách nhiệm vụ ({activeTasks.length} đang làm)</h2>
              {activeTasks.length === 0 && <p className="text-sm text-slate-500">Chưa có nhiệm vụ nào.</p>}
              <ul className="divide-y divide-slate-100">
                {activeTasks.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div>
                      <p className="font-medium">{t.title}</p>
                      <p className="text-xs text-slate-500">
                        {t.estimatedMinutes}p · {PRIORITY_LABELS[t.priority]} · Hạn {formatDateTime(t.deadlineAt, timezone)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        className="btn-secondary"
                        onClick={() => run(() => api(`/api/tasks/${t.id}`, "PATCH", { status: "DONE" }), "Đã đánh dấu xong")}
                      >
                        Đánh dấu xong
                      </button>
                      <button
                        className="btn-secondary"
                        onClick={() => run(() => api(`/api/tasks/${t.id}`, "DELETE"), "Đã lưu trữ nhiệm vụ")}
                      >
                        Lưu trữ
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {doneTasks.length > 0 && (
                <p className="mt-3 text-xs text-slate-500">Đã xong tuần này: {doneTasks.length} nhiệm vụ.</p>
              )}
            </section>

            <section className="card">
              <h2 className="mb-3 font-semibold">Lịch cố định / khung giờ khóa</h2>
              {events.filter((e) => e.status !== "ARCHIVED").length === 0 && (
                <p className="text-sm text-slate-500">Chưa có lịch cố định.</p>
              )}
              <ul className="divide-y divide-slate-100">
                {events
                  .filter((e) => e.status !== "ARCHIVED")
                  .map((ev) => (
                    <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <div>
                        <p className="font-medium">
                          {ev.title} {ev.isLocked ? "🔒" : ""}
                        </p>
                        <p className="text-xs text-slate-500">
                          {EVENT_TYPES.find((t) => t.value === ev.type)?.label ?? ev.type} ·{" "}
                          {formatDateTime(ev.startAt, timezone)} → {formatDateTime(ev.endAt, timezone)}
                          {ev.recurrenceRule ? ` · ${ev.recurrenceRule}` : ""}
                          {ev.isRecurringParent ? " (chuỗi lặp)" : ""}
                        </p>
                      </div>
                      <button
                        className="btn-secondary"
                        onClick={() => run(() => api(`/api/calendar-events/${ev.id}`, "DELETE"), "Đã lưu trữ lịch cố định")}
                      >
                        Lưu trữ
                      </button>
                    </li>
                  ))}
              </ul>
            </section>
          </div>
        )}

        {tab === "week" && (
          <section className="card">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Lịch tuần {weekLabel}</h2>
              <span className="text-xs text-slate-500">Múi giờ: {timezone}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-7">
              {days.map((day) => (
                <div key={day.dateKey} className="rounded-lg border border-slate-200 p-2">
                  <p className="mb-2 text-sm font-semibold text-slate-700">{day.label}</p>
                  {(occurrencesByDay.get(day.dateKey) ?? []).length === 0 && (
                    <p className="text-xs text-slate-400">(trống)</p>
                  )}
                  <ul className="space-y-1">
                    {(occurrencesByDay.get(day.dateKey) ?? []).map((occ, idx) => (
                      <li key={idx} className="rounded bg-slate-100 px-2 py-1 text-xs">
                        <span className="font-medium">{formatTime(occ.startAt, timezone)}–{formatTime(occ.endAt, timezone)}</span>{" "}
                        {occ.title} {occ.isLocked ? "🔒" : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-slate-500">
              Nhiệm vụ chưa xếp lịch: {activeTasks.length}. Nút &ldquo;Đề xuất lịch tối ưu&rdquo; sẽ mở ở Sprint 2 (Draft → Preview → Confirm).
            </p>
          </section>
        )}

        {tab === "settings" && (
          <section className="card max-w-2xl">
            <h2 className="mb-3 font-semibold">Hồ sơ & cài đặt lập lịch</h2>
            <form className="grid gap-3 sm:grid-cols-2" onSubmit={submitSettings}>
              <div>
                <label className="label">Tên hiển thị</label>
                <input className="field" value={settings.displayName} onChange={(e) => setSettings({ ...settings, displayName: e.target.value })} />
              </div>
              <div>
                <label className="label">Múi giờ</label>
                <input className="field" value={settings.timezone} onChange={(e) => setSettings({ ...settings, timezone: e.target.value })} />
              </div>
              <div>
                <label className="label">Giờ ngủ bắt đầu</label>
                <input className="field" type="time" value={settings.sleepStart} onChange={(e) => setSettings({ ...settings, sleepStart: e.target.value })} />
              </div>
              <div>
                <label className="label">Giờ ngủ kết thúc</label>
                <input className="field" type="time" value={settings.sleepEnd} onChange={(e) => setSettings({ ...settings, sleepEnd: e.target.value })} />
              </div>
              {(
                [
                  ["defaultBufferMinutes", "Buffer mặc định (phút)"],
                  ["maxContinuousStudyMinutes", "Học liên tục tối đa (phút)"],
                  ["breakMinutes", "Nghỉ giữa hiệp (phút)"],
                  ["minChunkMinutes", "Chunk tối thiểu (phút)"],
                  ["maxTaskMinutes", "Thời lượng task tối đa (phút)"],
                  ["dailyLoadWarningHours", "Cảnh báo tải ngày (giờ)"],
                  ["dailyLoadStrongWarningHours", "Cảnh báo mạnh tải ngày (giờ)"],
                ] as const
              ).map(([key, label]) => (
                <div key={key}>
                  <label className="label">{label}</label>
                  <input
                    className="field"
                    inputMode="numeric"
                    value={settings[key]}
                    onChange={(e) => setSettings({ ...settings, [key]: Number(e.target.value) })}
                  />
                </div>
              ))}
              <div className="sm:col-span-2">
                <label className="label">Mục tiêu</label>
                <textarea className="field" rows={2} value={settings.goals} onChange={(e) => setSettings({ ...settings, goals: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <button className="btn-primary">Lưu cài đặt</button>
              </div>
            </form>
          </section>
        )}
      </main>
    </div>
  );
}
