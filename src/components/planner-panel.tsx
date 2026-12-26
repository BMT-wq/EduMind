"use client";

import { useEffect, useMemo, useState } from "react";
import { fromLocalParts, toLocalParts } from "@/shared/time";

export type BlockDto = {
  id: string;
  taskId: string | null;
  startAt: string;
  endAt: string;
  blockStatus: string;
  origin: string;
  isManuallyEdited: boolean;
  reasonText: string | null;
};

export type VersionDto = {
  id: string;
  versionNumber: number;
  kind: string;
  status: string;
  basedOnVersionId: string | null;
  restoredFromVersionId: string | null;
  basePlanningRevision: number;
  trigger: string;
  conflicts: Array<{
    taskId?: string;
    unscheduledMinutes?: number;
    reason?: string;
    message?: string;
    code?: string;
  }>;
  engineWarnings: Array<{ code?: string; dateKey?: string; message?: string }>;
  explanationSource: string;
  fallbackMessage: string | null;
  createdAt: string;
  confirmedAt: string | null;
  blocks: BlockDto[];
};

export type DiffItem = {
  blockId: string;
  taskId: string | null;
  taskTitle: string;
  subject: string | null;
  status: "NEW" | "MOVED" | "KEPT" | "REMOVED";
  fromStartAt: string | null;
  fromEndAt: string | null;
  toStartAt: string | null;
  toEndAt: string | null;
  reason: string;
};

export type PlannerDraftView = {
  active: VersionDto | null;
  draft: VersionDto | null;
  diff: DiffItem[];
  profileRevision: number;
  timezone: string;
};

export type HistoryVersion = VersionDto & {
  label: string;
  restoredFromVersionNumber: number | null;
  restorable: boolean;
  conflictReasons: string[];
  blockCount: number;
};

export type HistoryData = {
  activeVersionId: string | null;
  profileRevision: number;
  versions: HistoryVersion[];
};

export type NotificationDto = {
  id: string;
  type: string;
  title: string;
  body: string;
  groupCount: number;
  readAt: string | null;
  createdAt: string;
};

export const PROGRESS_STEPS = [
  "Đang kiểm tra lịch cố định…",
  "Đang tìm khung giờ trống…",
  "Đang tạo giải thích…",
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatTime(iso: string, timezone: string): string {
  const p = toLocalParts(new Date(iso), timezone);
  return `${pad2(p.hours)}:${pad2(p.minutes)}`;
}

export function formatDate(iso: string, timezone: string): string {
  const p = toLocalParts(new Date(iso), timezone);
  return `${pad2(p.day)}/${pad2(p.month + 1)}/${p.year}`;
}

export function formatDateTime(iso: string, timezone: string): string {
  return `${formatTime(iso, timezone)} ${formatDate(iso, timezone)}`;
}

function toInputValue(iso: string, timezone: string): string {
  const p = toLocalParts(new Date(iso), timezone);
  return `${p.year}-${pad2(p.month + 1)}-${pad2(p.day)}T${pad2(p.hours)}:${pad2(p.minutes)}`;
}

function inputValueToIso(value: string, timezone: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error("Giờ không hợp lệ.");
  const [, y, mo, d, h, mi] = match;
  return fromLocalParts(
    {
      year: Number(y),
      month: Number(mo) - 1,
      day: Number(d),
      hours: Number(h),
      minutes: Number(mi),
    },
    timezone,
  ).toISOString();
}

const DIFF_LABELS: Record<DiffItem["status"], string> = {
  NEW: "MỚI",
  MOVED: "ĐÃ DỜI",
  KEPT: "GIỮ NGUYÊN",
  REMOVED: "ĐÃ HỦY",
};

export function DraftScreen(props: {
  timezone: string;
  view: PlannerDraftView | null;
  loading: boolean;
  step: number;
  error: string;
  stale: boolean;
  notice: string;
  confirming: boolean;
  onCancelWait: () => void;
  onDiscard: () => void;
  onRegenerate: () => void;
  onConfirm: (acknowledged: boolean) => void;
  onPatched: (view: PlannerDraftView) => void;
}) {
  const { timezone, view, loading, step, error, stale, notice, confirming } = props;
  const draft = view?.draft ?? null;
  const [ack, setAck] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [editValues, setEditValues] = useState<Record<string, { start: string; end: string }>>({});
  const [editError, setEditError] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    setAck(false);
    setShowEdit(false);
    setEditError("");
  }, [draft?.id]);

  const diffByBlock = useMemo(() => {
    const map = new Map<string, DiffItem>();
    for (const item of view?.diff ?? []) {
      if (item.blockId) map.set(item.blockId, item);
    }
    return map;
  }, [view]);

  const warnings = draft?.engineWarnings ?? [];
  const conflicts = draft?.conflicts ?? [];
  const needsAck = warnings.length > 0 || conflicts.length > 0;
  const isEmpty = Boolean(draft) && draft!.blocks.length === 0;

  function openEdit() {
    if (!draft) return;
    const values: Record<string, { start: string; end: string }> = {};
    for (const b of draft.blocks) {
      values[b.id] = {
        start: toInputValue(b.startAt, timezone),
        end: toInputValue(b.endAt, timezone),
      };
    }
    setEditValues(values);
    setEditError("");
    setShowEdit(true);
  }

  async function submitEdit() {
    if (!draft) return;
    setSavingEdit(true);
    setEditError("");
    try {
      const edits = draft.blocks
        .filter((b) => {
          const start = editValues[b.id]?.start ?? toInputValue(b.startAt, timezone);
          const end = editValues[b.id]?.end ?? toInputValue(b.endAt, timezone);
          return start !== toInputValue(b.startAt, timezone) || end !== toInputValue(b.endAt, timezone);
        })
        .map((b) => ({
          blockId: b.id,
          startAt: inputValueToIso(editValues[b.id].start, timezone),
          endAt: inputValueToIso(editValues[b.id].end, timezone),
        }));
      if (edits.length === 0) {
        setShowEdit(false);
        return;
      }
      const res = await fetch("/api/planner/draft", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draftId: draft.id, edits }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEditError(data?.error?.message ?? "Không thể cập nhật bản nháp. Giờ hợp lệ trước đó được giữ nguyên.");
        return;
      }
      props.onPatched(data as PlannerDraftView);
      setShowEdit(false);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Không thể cập nhật bản nháp.");
    } finally {
      setSavingEdit(false);
    }
  }

  if (loading) {
    return (
      <section className="card" data-testid="draft-loading">
        <h2 className="mb-2 text-lg font-semibold">Đang tạo bản nháp lịch học cho bạn</h2>
        <p className="mb-3 text-sm text-slate-600">Lịch hiện tại vẫn được giữ nguyên.</p>
        <ul className="mb-4 space-y-1 text-sm text-slate-700" aria-live="polite">
          {PROGRESS_STEPS.map((label, idx) => (
            <li key={label} className={idx <= step ? "font-medium text-indigo-700" : "text-slate-400"}>
              {idx < step ? "✓" : idx === step ? "…" : "○"} {label}
            </li>
          ))}
        </ul>
        <button className="btn-secondary touch-btn" onClick={props.onCancelWait}>
          Hủy chờ
        </button>
      </section>
    );
  }

  if (error && !draft) {
    return (
      <section className="card" data-testid="draft-error" role="alert">
        <h2 className="mb-2 text-lg font-semibold">Chưa thể tạo đề xuất</h2>
        <p className="mb-3 text-sm text-red-700">{error}</p>
        <p className="mb-4 text-sm text-slate-600">
          Lịch hiện tại của bạn vẫn an toàn và chưa bị thay đổi.
        </p>
        <button className="btn-primary touch-btn" onClick={props.onRegenerate}>
          Thử lại
        </button>
      </section>
    );
  }

  if (!draft) {
    return (
      <section className="card" data-testid="draft-empty">
        <h2 className="mb-2 text-lg font-semibold">Bắt đầu nhanh với 3 bước</h2>
        <p className="mb-3 text-sm text-slate-600">
          Chưa có bản nháp nào. Hãy thêm môn học, lịch cố định/giờ ngủ và ít nhất một nhiệm vụ, sau đó bấm
          &ldquo;Đề xuất lịch tối ưu&rdquo;.
        </p>
        <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-slate-700">
          <li>Thêm môn học trong phần Cài đặt (tùy chọn).</li>
          <li>Thêm lịch cố định hoặc kiểm tra giờ ngủ.</li>
          <li>Thêm nhiệm vụ có deadline và thời lượng.</li>
        </ol>
        <button className="btn-primary touch-btn" onClick={props.onRegenerate}>
          Đề xuất lịch tối ưu
        </button>
      </section>
    );
  }

  return (
    <section className="space-y-4" data-testid="draft-screen" data-draft-id={draft.id}>
      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Xem trước bản nháp #{draft.versionNumber}</h2>
          <button className="btn-secondary touch-btn" data-testid="discard-draft" onClick={props.onDiscard}>
            Hủy bỏ
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="badge-draft">Bản nháp — Chưa áp dụng</span>
          <span className="text-xs text-slate-500">Múi giờ: {timezone}</span>
        </div>
      </div>

      {notice && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status">
          {notice}
        </p>
      )}

      {stale && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert" data-testid="stale-draft">
          <p className="mb-2">
            Bản nháp này đã cũ vì lịch hoặc dữ liệu nền đã thay đổi. Lịch hiện tại của bạn vẫn được giữ nguyên.
            Vui lòng tạo lại bản nháp mới.
          </p>
          <button className="btn-primary touch-btn" onClick={props.onRegenerate}>
            Tạo lại bản nháp mới
          </button>
        </div>
      )}

      {draft.fallbackMessage && (
        <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900" data-testid="fallback-banner">
          {draft.fallbackMessage}
        </p>
      )}

      {error && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}

      {(warnings.length > 0 || conflicts.length > 0) && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="warnings-panel">
          <p className="mb-1 font-semibold">Cảnh báo / xung đột cần bạn lưu ý</p>
          <ul className="mb-2 list-disc space-y-1 pl-5">
            {warnings.map((w, i) => (
              <li key={`w-${i}`}>{w.message ?? w.code}</li>
            ))}
            {conflicts.map((c, i) => (
              <li key={`c-${i}`}>
                {c.reason ?? c.message ?? c.code}
                {typeof c.unscheduledMinutes === "number" ? ` (còn thiếu ${c.unscheduledMinutes} phút)` : ""}
              </li>
            ))}
          </ul>
          <label className="flex items-start gap-2 text-sm" data-testid="ack-label">
            <input
              type="checkbox"
              className="mt-1 h-5 w-5"
              checked={ack}
              onChange={(e) => setAck(e.target.checked)}
              data-testid="ack-checkbox"
            />
            <span>Tôi hiểu cảnh báo và vẫn muốn tiếp tục áp dụng bản nháp này</span>
          </label>
        </div>
      )}

      {isEmpty ? (
        <div className="card text-sm text-slate-600" data-testid="draft-empty-blocks">
          Chưa có nhiệm vụ nào để xếp lịch. Hãy thêm nhiệm vụ rồi tạo lại bản nháp.
        </div>
      ) : (
        <div className="space-y-2" data-testid="diff-list">
          {view!.diff.map((item, idx) => (
            <article key={`${item.blockId}-${idx}`} className="card" data-testid="diff-card">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`badge-${item.status.toLowerCase()}`}>{DIFF_LABELS[item.status]}</span>
                <span className="font-medium">{item.taskTitle}</span>
                {item.subject && <span className="text-xs text-slate-500">· {item.subject}</span>}
              </div>
              <p className="mt-1 text-sm text-slate-700">
                {item.status === "NEW" && item.toStartAt && item.toEndAt && (
                  <>
                    Xếp mới: {formatDate(item.toStartAt, timezone)} {formatTime(item.toStartAt, timezone)}–
                    {formatTime(item.toEndAt, timezone)}
                  </>
                )}
                {item.status === "MOVED" && item.fromStartAt && item.toStartAt && item.toEndAt && (
                  <>
                    Từ {formatDateTime(item.fromStartAt, timezone)} → sang {formatDateTime(item.toStartAt, timezone)}–
                    {formatTime(item.toEndAt, timezone)}
                  </>
                )}
                {item.status === "KEPT" && item.toStartAt && item.toEndAt && (
                  <>
                    {formatDate(item.toStartAt, timezone)} {formatTime(item.toStartAt, timezone)}–
                    {formatTime(item.toEndAt, timezone)}
                  </>
                )}
                {item.status === "REMOVED" && item.fromStartAt && (
                  <>Bỏ khỏi đề xuất: {formatDateTime(item.fromStartAt, timezone)}</>
                )}
              </p>
              <p className="mt-1 text-xs text-slate-600">Lý do: {item.reason}</p>
            </article>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          className="btn-secondary touch-btn"
          data-testid="open-edit"
          onClick={openEdit}
          disabled={draft.blocks.length === 0 || stale}
        >
          Chỉnh giờ
        </button>
        <button className="btn-secondary touch-btn" onClick={props.onRegenerate} disabled={confirming}>
          Tạo lại bản nháp
        </button>
      </div>

      {showEdit && (
        <div className="card border-indigo-300" data-testid="edit-dialog" role="dialog" aria-label="Chỉnh giờ bản nháp">
          <h3 className="mb-2 font-semibold">Chỉnh giờ bản nháp</h3>
          <p className="mb-3 text-xs text-slate-500">
            Mọi thay đổi đều được kiểm tra lại lịch khóa, giờ ngủ, deadline và giới hạn học liên tục trước khi lưu nháp.
          </p>
          <div className="space-y-3">
            {draft.blocks.map((b) => {
              const item = diffByBlock.get(b.id);
              return (
                <div key={b.id} className="rounded-md border border-slate-200 p-2">
                  <p className="mb-1 text-sm font-medium">{item?.taskTitle ?? "Nhiệm vụ"}</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className="label">Bắt đầu ({timezone})</label>
                      <input
                        type="datetime-local"
                        className="field"
                        data-testid={`edit-start-${b.id}`}
                        value={editValues[b.id]?.start ?? ""}
                        onChange={(e) =>
                          setEditValues((prev) => ({
                            ...prev,
                            [b.id]: { ...prev[b.id], start: e.target.value },
                          }))
                        }
                      />
                    </div>
                    <div>
                      <label className="label">Kết thúc ({timezone})</label>
                      <input
                        type="datetime-local"
                        className="field"
                        data-testid={`edit-end-${b.id}`}
                        value={editValues[b.id]?.end ?? ""}
                        onChange={(e) =>
                          setEditValues((prev) => ({
                            ...prev,
                            [b.id]: { ...prev[b.id], end: e.target.value },
                          }))
                        }
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {editError && (
            <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" role="alert" data-testid="edit-error">
              {editError}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-primary touch-btn" data-testid="update-draft" onClick={submitEdit} disabled={savingEdit}>
              {savingEdit ? "Đang kiểm tra…" : "Cập nhật bản nháp"}
            </button>
            <button className="btn-secondary touch-btn" onClick={() => setShowEdit(false)} disabled={savingEdit}>
              Đóng
            </button>
          </div>
        </div>
      )}

      <div className="sticky bottom-0 z-10 border-t border-slate-200 bg-white/95 p-3 backdrop-blur">
        <button
          className="btn-primary touch-btn w-full"
          data-testid="confirm-apply"
          disabled={
            confirming ||
            stale ||
            draft.blocks.length === 0 ||
            (needsAck && !ack) ||
            loading
          }
          onClick={() => props.onConfirm(ack)}
        >
          {confirming ? "Đang áp dụng…" : "Xác nhận áp dụng"}
        </button>
      </div>
    </section>
  );
}

export function HistoryScreen(props: {
  timezone: string;
  data: HistoryData | null;
  loading: boolean;
  error: string;
  busyId: string | null;
  onReload: () => void;
  onRestore: (version: HistoryVersion) => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  if (props.loading) {
    return (
      <section className="card" data-testid="history-loading">
        <p className="text-sm text-slate-600">Đang tải lịch sử phiên bản…</p>
      </section>
    );
  }
  if (props.error) {
    return (
      <section className="card" role="alert">
        <p className="mb-2 text-sm text-red-700">{props.error}</p>
        <button className="btn-secondary touch-btn" onClick={props.onReload}>
          Thử lại
        </button>
      </section>
    );
  }
  const versions = props.data?.versions ?? [];
  return (
    <section className="space-y-3" data-testid="history-screen">
      <div className="card flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Lịch sử phiên bản & Khôi phục</h2>
          <p className="text-xs text-slate-500">
            Chọn đúng phiên bản đích cần khôi phục. Phiên bản đang áp dụng chỉ xem, không có nút khôi phục.
          </p>
        </div>
        <button className="btn-secondary touch-btn" onClick={props.onReload}>
          Tải lại
        </button>
      </div>
      {versions.length === 0 && (
        <div className="card text-sm text-slate-600">Chưa có phiên bản lịch nào được áp dụng.</div>
      )}
      {versions.map((v) => {
        const isActive = v.status === "ACTIVE";
        return (
          <article key={v.id} className="card" data-testid="history-item" data-status={v.status}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold">
                  {v.label}{" "}
                  {isActive && <span className="badge-active">ĐANG ÁP DỤNG</span>}
                </p>
                <p className="text-xs text-slate-500">
                  Trạng thái: {v.status} · {v.blockCount} khối · Tạo lúc {formatDateTime(v.createdAt, props.timezone)}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  className="btn-secondary touch-btn"
                  onClick={() => setExpandedId((cur) => (cur === v.id ? null : v.id))}
                >
                  {expandedId === v.id ? "Ẩn" : "Xem"}
                </button>
                {!isActive && (
                  <button
                    className="btn-primary touch-btn"
                    disabled={!v.restorable || props.busyId === v.id}
                    title={
                      v.restorable
                        ? `Khôi phục phiên bản #${v.versionNumber}`
                        : v.conflictReasons.join(" ") || "Không thể khôi phục trực tiếp."
                    }
                    onClick={() => props.onRestore(v)}
                    data-testid="restore-version"
                  >
                    {props.busyId === v.id ? "Đang kiểm tra…" : "Khôi phục"}
                  </button>
                )}
              </div>
            </div>
            {!isActive && !v.restorable && (
              <p className="mt-2 text-xs text-amber-800" data-testid="restore-disabled-reason">
                Không thể khôi phục trực tiếp: {v.conflictReasons.join(" ")}
              </p>
            )}
            {expandedId === v.id && (
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {v.blocks.length === 0 && <li className="py-1 text-slate-500">Không có khối học.</li>}
                {v.blocks.map((b) => (
                  <li key={b.id} className="py-1">
                    {formatDateTime(b.startAt, props.timezone)} – {formatTime(b.endAt, props.timezone)} ·{" "}
                    {b.taskId ? `Nhiệm vụ ${b.taskId.slice(0, 8)}` : "Nhiệm vụ đã xóa"} · {b.reasonText ?? ""}
                  </li>
                ))}
              </ul>
            )}
          </article>
        );
      })}
    </section>
  );
}

export function NotificationsPanel(props: {
  timezone: string;
  notifications: NotificationDto[];
  loading: boolean;
  error: string;
  onRetry: () => void;
  onMarkRead: (id: string) => void;
}) {
  if (props.loading) {
    return (
      <section className="card">
        <p className="text-sm text-slate-600">Đang tải thông báo…</p>
      </section>
    );
  }
  return (
    <section className="space-y-3" data-testid="notifications-panel">
      <div className="card">
        <h2 className="text-lg font-semibold">Thông báo trong ứng dụng</h2>
        <p className="text-xs text-slate-500">
          Nhắc học bị tạm ẩn trong khung giờ ngủ. Các thay đổi lịch liên tiếp trong 5 phút được gom nhóm.
        </p>
      </div>
      {props.error && (
        <div className="card" role="alert" data-testid="notifications-error">
          <p className="mb-2 text-sm text-red-700">{props.error}</p>
          <button className="btn-secondary touch-btn" onClick={props.onRetry}>
            Thử lại
          </button>
        </div>
      )}
      {props.notifications.length === 0 && !props.error && (
        <div className="card text-sm text-slate-600">Chưa có thông báo nào.</div>
      )}
      {props.notifications.map((n) => (
        <article key={n.id} className={`card ${n.readAt ? "opacity-70" : "border-indigo-300"}`} data-testid="notification-item">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-semibold">
                {n.title}{" "}
                {n.groupCount > 1 && (
                  <span className="badge-draft">Đã gom {n.groupCount} thay đổi trong 5 phút</span>
                )}
              </p>
              <p className="text-sm text-slate-700">{n.body}</p>
              <p className="mt-1 text-xs text-slate-500">{formatDateTime(n.createdAt, props.timezone)}</p>
            </div>
            {!n.readAt && (
              <button className="btn-secondary touch-btn" onClick={() => props.onMarkRead(n.id)}>
                Đánh dấu đã đọc
              </button>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
