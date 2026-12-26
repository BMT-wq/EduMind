"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { localDateKey } from "@/shared/time";
import {
  DraftScreen,
  HistoryScreen,
  NotificationsPanel,
  type HistoryData,
  type HistoryVersion,
  type NotificationDto,
  type PlannerDraftView,
} from "@/components/planner-panel";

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
    hourCycle: "h23",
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
    hourCycle: "h23",
  }).format(new Date(iso));
}

export function Workspace(props: Props) {
  const { user, timezone, weekLabel, days, profile, tasks, events, occurrences } = props;
  const router = useRouter();
  const [tab, setTab] = useState<
    "plan" | "week" | "settings" | "draft" | "history" | "notifications"
  >("plan");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [showUndoToast, setShowUndoToast] = useState(false);

  // Planner / Screen 3 state
  const [draftView, setDraftView] = useState<PlannerDraftView | null>(null);
  const [generating, setGenerating] = useState(false);
  const [progressStep, setProgressStep] = useState(0);
  const [plannerError, setPlannerError] = useState("");
  const [plannerNotice, setPlannerNotice] = useState("");
  const [staleDraft, setStaleDraft] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);
  const confirmKeyRef = useRef<{ draftId: string; key: string } | null>(null);
  const progressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Screen 4 state
  const [historyData, setHistoryData] = useState<HistoryData | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [restoreBusyId, setRestoreBusyId] = useState<string | null>(null);

  // Notifications state
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState("");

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

  function stopProgressTimer() {
    if (progressTimerRef.current) {
      clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
  }

  function cancelWait() {
    abortRef.current?.abort();
    seqRef.current += 1;
    stopProgressTimer();
    setGenerating(false);
    setPlannerNotice("Đã hủy chờ. Lịch hiện tại vẫn được giữ nguyên.");
  }

  async function generateDraft() {
    abortRef.current?.abort();
    seqRef.current += 1;
    const seq = seqRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setGenerating(true);
    setProgressStep(0);
    setPlannerError("");
    setPlannerNotice("");
    setStaleDraft(false);
    setTab("draft");
    stopProgressTimer();
    progressTimerRef.current = setInterval(() => {
      setProgressStep((s) => Math.min(s + 1, 2));
    }, 700);
    try {
      const res = await fetch("/api/planner/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (controller.signal.aborted || seq !== seqRef.current) return;
      if (!res.ok) {
        setPlannerError(
          data?.error?.message ??
            "Không thể tạo đề xuất lúc này. Lịch hiện tại của bạn vẫn an toàn và chưa bị thay đổi. Vui lòng thử lại sau ít phút.",
        );
        return;
      }
      setDraftView(data as PlannerDraftView);
      setToast("");
    } catch (err) {
      if (
        (err instanceof Error && err.name === "AbortError") ||
        controller.signal.aborted ||
        seq !== seqRef.current
      ) {
        return;
      }
      setPlannerError(
        "Không thể tạo đề xuất lúc này. Lịch hiện tại của bạn vẫn an toàn và chưa bị thay đổi. Vui lòng thử lại sau ít phút.",
      );
    } finally {
      if (seq === seqRef.current) {
        setGenerating(false);
        stopProgressTimer();
      }
    }
  }

  async function confirmDraft(acknowledged: boolean) {
    const draft = draftView?.draft;
    if (!draft || confirming) return;
    if (!confirmKeyRef.current || confirmKeyRef.current.draftId !== draft.id) {
      confirmKeyRef.current = {
        draftId: draft.id,
        key: typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `confirm-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      };
    }
    setConfirming(true);
    setPlannerError("");
    setPlannerNotice("");
    try {
      const res = await fetch("/api/planner/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          draftId: draft.id,
          expectedBaseVersionId: draft.basedOnVersionId,
          expectedPlanningRevision: draftView?.profileRevision ?? draft.basePlanningRevision,
          idempotencyKey: confirmKeyRef.current.key,
          acknowledgedWarnings: acknowledged,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = data?.error?.code;
        if (res.status === 409 && code === "STALE_DRAFT") {
          setStaleDraft(true);
          setPlannerNotice("");
          return;
        }
        if (res.status === 409 && code === "DRAFT_ALREADY_PROCESSED") {
          setStaleDraft(true);
          return;
        }
        setPlannerError(data?.error?.message ?? "Không thể áp dụng lịch lúc này. Lịch hiện tại vẫn được giữ nguyên.");
        return;
      }
      setToast(`Đã áp dụng lịch học mới #${data?.version?.versionNumber ?? ""}.`);
      setShowUndoToast(true);
      setDraftView(null);
      confirmKeyRef.current = null;
      setTab("week");
      router.refresh();
    } catch {
      setPlannerError("Không thể áp dụng lịch lúc này. Lịch hiện tại vẫn được giữ nguyên.");
    } finally {
      setConfirming(false);
    }
  }

  function discardDraft() {
    setDraftView(null);
    setPlannerNotice("");
    setStaleDraft(false);
    setTab("week");
  }

  async function loadHistory() {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const res = await fetch("/api/planner/versions");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setHistoryError(data?.error?.message ?? "Không thể tải lịch sử phiên bản.");
        return;
      }
      setHistoryData(data as HistoryData);
    } catch {
      setHistoryError("Không thể tải lịch sử phiên bản.");
    } finally {
      setHistoryLoading(false);
    }
  }

  async function openHistory() {
    setTab("history");
    await loadHistory();
  }

  async function restoreVersion(version: HistoryVersion) {
    if (restoreBusyId) return;
    setRestoreBusyId(version.id);
    setError("");
    setToast("");
    try {
      const res = await fetch(`/api/planner/versions/${version.id}/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey:
            typeof crypto !== "undefined" && "randomUUID" in crypto
              ? crypto.randomUUID()
              : `restore-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          expectedBaseVersionId: historyData?.activeVersionId ?? null,
          expectedPlanningRevision: historyData?.profileRevision ?? 0,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error?.message ?? "Không thể khôi phục phiên bản này.");
        return;
      }
      if (data?.status === "draft") {
        const draftId = data.version?.id;
        const viewRes = await fetch(`/api/planner/draft?draftId=${encodeURIComponent(draftId)}`);
        const viewData = await viewRes.json().catch(() => ({}));
        if (viewRes.ok) {
          setDraftView(viewData as PlannerDraftView);
          setPlannerNotice(
            `Không thể khôi phục trực tiếp từ #${version.versionNumber} vì lịch/dữ liệu hiện tại đã thay đổi. Hệ thống đã tạo bản nháp khôi phục để bạn xem trước.`,
          );
          setStaleDraft(false);
          setPlannerError("");
          setTab("draft");
        } else {
          setError(viewData?.error?.message ?? "Không thể mở bản nháp khôi phục.");
        }
        return;
      }
      const newNumber = data?.version?.versionNumber;
      setToast(`Đã khôi phục từ #${version.versionNumber} sang phiên bản mới #${newNumber}.`);
      setShowUndoToast(false);
      await loadHistory();
      router.refresh();
    } catch {
      setError("Không thể khôi phục phiên bản này.");
    } finally {
      setRestoreBusyId(null);
    }
  }

  async function loadNotifications() {
    setNotificationsLoading(true);
    setNotificationsError("");
    try {
      const res = await fetch("/api/notifications");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotificationsError(data?.error?.message ?? "Không thể tải thông báo. Vui lòng thử lại.");
        return;
      }
      setNotifications((data?.notifications ?? []) as NotificationDto[]);
    } catch {
      setNotificationsError("Không thể tải thông báo. Vui lòng thử lại.");
    } finally {
      setNotificationsLoading(false);
    }
  }

  async function openNotifications() {
    setTab("notifications");
    await loadNotifications();
  }

  async function markNotificationRead(id: string) {
    const previous = notifications.find((n) => n.id === id);
    if (!previous || previous.readAt) return;
    setNotificationsError("");
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, readAt: new Date().toISOString() } : n)),
    );
    try {
      const res = await fetch(`/api/notifications/${id}`, { method: "PATCH" });
      if (!res.ok) throw new Error("mark-read failed");
    } catch {
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, readAt: previous.readAt } : n)),
      );
      setNotificationsError("Không thể đánh dấu đã đọc. Vui lòng thử lại.");
    }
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
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["plan", "Nhiệm vụ & Lịch cố định"],
                ["week", "Lịch tuần"],
                ["draft", "Bản nháp"],
                ["history", "Lịch sử"],
                ["notifications", "Thông báo"],
                ["settings", "Cài đặt"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={tab === key ? "btn-primary" : "btn-secondary"}
                onClick={() => {
                  if (key === "history") {
                    void openHistory();
                  } else if (key === "notifications") {
                    void openNotifications();
                  } else if (key === "draft") {
                    setTab("draft");
                    if (!draftView && !generating) {
                      void (async () => {
                        const res = await fetch("/api/planner/draft").catch(() => null);
                        if (res && res.ok) {
                          const data = await res.json().catch(() => null);
                          if (data) setDraftView(data as PlannerDraftView);
                        }
                      })();
                    }
                  } else {
                    setTab(key);
                  }
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
            <span>
              Tuần này đã học: <strong>{((props.progressMinutes ?? 0) / 60).toFixed(1)} giờ</strong>
            </span>
            <button
              className="btn-primary touch-btn"
              data-testid="generate-draft"
              disabled={generating}
              onClick={() => void generateDraft()}
            >
              {generating ? "Đang tạo bản nháp…" : "Đề xuất lịch tối ưu"}
            </button>
          </div>
        </div>

        {toast && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
            <span>{toast}</span>
            {showUndoToast && (
              <button
                className="btn-secondary touch-btn"
                onClick={() => {
                  setShowUndoToast(false);
                  void openHistory();
                }}
              >
                Hoàn tác
              </button>
            )}
          </div>
        )}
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

        {tab === "draft" && (
          <DraftScreen
            timezone={timezone}
            view={draftView}
            loading={generating}
            step={progressStep}
            error={plannerError}
            stale={staleDraft}
            notice={plannerNotice}
            confirming={confirming}
            onCancelWait={cancelWait}
            onDiscard={discardDraft}
            onRegenerate={() => void generateDraft()}
            onConfirm={(acknowledged) => void confirmDraft(acknowledged)}
            onPatched={(view) => {
              setDraftView(view);
              setPlannerError("");
              setStaleDraft(false);
            }}
          />
        )}

        {tab === "history" && (
          <HistoryScreen
            timezone={timezone}
            data={historyData}
            loading={historyLoading}
            error={historyError}
            busyId={restoreBusyId}
            onReload={() => void loadHistory()}
            onRestore={(version) => void restoreVersion(version)}
          />
        )}

        {tab === "notifications" && (
          <NotificationsPanel
            timezone={timezone}
            notifications={notifications}
            loading={notificationsLoading}
            error={notificationsError}
            onRetry={() => void loadNotifications()}
            onMarkRead={(id) => void markNotificationRead(id)}
          />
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
