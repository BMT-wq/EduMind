import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/shared/db";
import { AppError, conflict, notFound } from "@/shared/errors";
import {
  addLocalDays,
  localDateKey,
  resolveOvernightTimes,
  startOfLocalDay,
} from "@/shared/time";
import { getOrCreateProfile, lockOwner, type UpdateProfileInput } from "@/modules/profile/service";
import { appendActivityLog } from "@/modules/activity-log/repo";
import { createNotification } from "@/modules/notifications/repo";
import { expandRecurrence, type CalendarEventLike } from "@/modules/calendar/recurrence";
import { planSchedule } from "@/modules/scheduling-engine/engine";
import type { EngineResult, EngineTask } from "@/modules/scheduling-engine/types";
import {
  buildSystemPrompt,
  buildUserSummary,
  FALLBACK_MESSAGE,
  getExplanationPort,
  ruleBasedExplanations,
  validateExplanation,
} from "./explanation";
import type { ConfirmDraftInput, PatchDraftInput, RestoreVersionInput } from "./validation";

export const DRAFT_DAILY_QUOTA = 20;
const MINUTE_MS = 60_000;
type Db = Prisma.TransactionClient | typeof prisma;

type ProfileRow = NonNullable<Awaited<ReturnType<typeof getOrCreateProfile>>>;
type TaskRow = Awaited<ReturnType<typeof prisma.task.findMany>>[number];
type EventRow = Awaited<ReturnType<typeof prisma.calendarEvent.findMany>>[number];

interface BlockLike {
  id?: string;
  taskId: string | null;
  startAt: Date;
  endAt: Date;
  origin?: string;
  reasonText?: string | null;
}

const ACTIVE_TASK_STATUSES = new Set(["TODO", "IN_PROGRESS"]);

function toEventLike(e: EventRow): CalendarEventLike {
  return {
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
  };
}

function engineProfile(profile: ProfileRow) {
  return {
    timezone: profile.timezone,
    sleepStart: profile.sleepStart,
    sleepEnd: profile.sleepEnd,
    defaultBufferMinutes: profile.defaultBufferMinutes,
    maxContinuousStudyMinutes: profile.maxContinuousStudyMinutes,
    breakMinutes: profile.breakMinutes,
    minChunkMinutes: profile.minChunkMinutes,
  };
}

export interface DraftMeta {
  engineWarnings: unknown[];
  explanationSource: "ai" | "rule_based";
  fallbackMessage: string | null;
}

function parseMeta(raw: unknown): DraftMeta {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    return {
      engineWarnings: Array.isArray(obj.engineWarnings) ? obj.engineWarnings : [],
      explanationSource: obj.explanationSource === "ai" ? "ai" : "rule_based",
      fallbackMessage: typeof obj.fallbackMessage === "string" ? obj.fallbackMessage : null,
    };
  }
  if (Array.isArray(raw)) {
    return { engineWarnings: raw, explanationSource: "rule_based", fallbackMessage: null };
  }
  return { engineWarnings: [], explanationSource: "rule_based", fallbackMessage: null };
}

export function serializeVersion<
  T extends {
    blocks: Array<{
      id: string;
      taskId: string | null;
      startAt: Date;
      endAt: Date;
      blockStatus: string;
      origin: string;
      isManuallyEdited: boolean;
      reasonText: string | null;
    }>;
    createdAt: Date;
    updatedAt: Date;
    confirmedAt: Date | null;
    warnings?: unknown;
    conflicts?: unknown;
  },
>(version: T) {
  const meta = parseMeta(version.warnings);
  return {
    id: (version as unknown as { id: string }).id,
    versionNumber: (version as unknown as { versionNumber: number }).versionNumber,
    kind: (version as unknown as { kind: string }).kind,
    status: (version as unknown as { status: string }).status,
    basedOnVersionId: (version as unknown as { basedOnVersionId: string | null }).basedOnVersionId,
    restoredFromVersionId: (version as unknown as { restoredFromVersionId: string | null })
      .restoredFromVersionId,
    basePlanningRevision: (version as unknown as { basePlanningRevision: number })
      .basePlanningRevision,
    idempotencyKey: (version as unknown as { idempotencyKey: string | null }).idempotencyKey,
    trigger: (version as unknown as { trigger: string }).trigger,
    conflicts: Array.isArray(version.conflicts) ? version.conflicts : [],
    engineWarnings: meta.engineWarnings,
    explanationSource: meta.explanationSource,
    fallbackMessage: meta.fallbackMessage,
    createdAt: version.createdAt,
    updatedAt: version.updatedAt,
    confirmedAt: version.confirmedAt,
    blocks: version.blocks.map((b) => ({
      id: b.id,
      taskId: b.taskId,
      startAt: b.startAt,
      endAt: b.endAt,
      blockStatus: b.blockStatus,
      origin: b.origin,
      isManuallyEdited: b.isManuallyEdited,
      reasonText: b.reasonText,
    })),
  };
}

export type SerializedVersion = ReturnType<typeof serializeVersion>;

function buildBusy(base: {
  blocks: BlockLike[];
  profile: ProfileRow;
  events: EventRow[];
}): { fixed: Array<{ start: Date; end: Date; title: string; buffer: number }>; sleep: Array<{ start: Date; end: Date }> } {
  const { blocks, profile, events } = base;
  if (blocks.length === 0) return { fixed: [], sleep: [] };
  const minStart = new Date(Math.min(...blocks.map((b) => b.startAt.getTime())));
  const maxEnd = new Date(Math.max(...blocks.map((b) => b.endAt.getTime())));
  const rangeStart = new Date(minStart.getTime() - 24 * 60 * MINUTE_MS);
  const rangeEnd = new Date(maxEnd.getTime() + 24 * 60 * MINUTE_MS);
  const occurrences = expandRecurrence(events.map(toEventLike), rangeStart, rangeEnd, profile.timezone).filter(
    (o) => o.status === "FIXED" || o.status === "LOCKED",
  );
  const fixed = occurrences.map((o) => {
    const buffer = o.bufferOverrideMinutes ?? profile.defaultBufferMinutes;
    return {
      title: o.title,
      buffer,
      start: new Date(o.startAt.getTime() - buffer * MINUTE_MS),
      end: new Date(o.endAt.getTime() + buffer * MINUTE_MS),
    };
  });
  const sleep: Array<{ start: Date; end: Date }> = [];
  let day = addLocalDays(startOfLocalDay(minStart, profile.timezone), -1, profile.timezone);
  const lastDay = startOfLocalDay(maxEnd, profile.timezone);
  while (day.getTime() <= lastDay.getTime()) {
    const win = resolveOvernightTimes(day, profile.sleepStart, profile.sleepEnd, profile.timezone);
    sleep.push(win);
    day = addLocalDays(day, 1, profile.timezone);
  }
  return { fixed, sleep };
}

export function validateBlocks(params: {
  blocks: BlockLike[];
  profile: ProfileRow;
  tasks: TaskRow[];
  events: EventRow[];
  now?: Date;
  requireFuture?: boolean;
  /** When set, the future check only applies to these block ids (PATCH edits). */
  requireFutureForIds?: Set<string>;
}): string[] {
  const { blocks, profile, tasks, events } = params;
  const now = params.now ?? new Date();
  const conflicts: string[] = [];
  if (blocks.length === 0) return conflicts;
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const { fixed, sleep } = buildBusy({ blocks, profile, events });

  for (const block of blocks) {
    const label = block.taskId ? `"${taskMap.get(block.taskId)?.title ?? "Nhiệm vụ"}"` : "(không rõ nhiệm vụ)";
    if (block.endAt.getTime() <= block.startAt.getTime()) {
      conflicts.push(`${label}: giờ kết thúc phải sau giờ bắt đầu.`);
      continue;
    }
    const mustBeFuture =
      params.requireFuture &&
      (!params.requireFutureForIds || (block.id !== undefined && params.requireFutureForIds.has(block.id)));
    if (mustBeFuture && block.startAt.getTime() < now.getTime() - 60_000) {
      conflicts.push(`${label}: không thể xếp vào thời gian đã qua.`);
    }
    const task = block.taskId ? taskMap.get(block.taskId) : undefined;
    if (!block.taskId || !task) {
      conflicts.push(`${label}: nhiệm vụ không tồn tại hoặc đã bị xóa.`);
    } else {
      if (!ACTIVE_TASK_STATUSES.has(task.status)) {
        conflicts.push(
          `${label}: nhiệm vụ đã ${task.status === "DONE" ? "hoàn thành" : "lưu trữ"} nên không thể xếp lịch.`,
        );
      }
      if (block.endAt.getTime() > task.deadlineAt.getTime()) {
        conflicts.push(`${label}: khối học vượt quá deadline.`);
      }
    }
    for (const f of fixed) {
      if (block.startAt.getTime() < f.end.getTime() && block.endAt.getTime() > f.start.getTime()) {
        conflicts.push(
          `${label}: đè lịch cố định/khóa "${f.title}" (gồm buffer ${f.buffer} phút).`,
        );
        break;
      }
    }
    for (const s of sleep) {
      if (block.startAt.getTime() < s.end.getTime() && block.endAt.getTime() > s.start.getTime()) {
        conflicts.push(`${label}: đè khung giờ ngủ ${profile.sleepStart}–${profile.sleepEnd}.`);
        break;
      }
    }
  }

  const sorted = [...blocks].sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i].startAt.getTime() < sorted[i - 1].endAt.getTime()) {
      conflicts.push("Các khối học trong bản nháp đang chồng lấn nhau.");
      break;
    }
  }

  let chainSum = 0;
  let prevEnd: Date | null = null;
  for (const block of sorted) {
    const minutes = Math.max(0, Math.round((block.endAt.getTime() - block.startAt.getTime()) / MINUTE_MS));
    let continues = false;
    if (prevEnd) {
      const gap = block.startAt.getTime() - prevEnd.getTime();
      const sameDay = localDateKey(block.startAt, profile.timezone) === localDateKey(prevEnd, profile.timezone);
      const busyBetween = [...fixed, ...sleep].some(
        (i) => i.start.getTime() < block.startAt.getTime() && i.end.getTime() > prevEnd!.getTime(),
      );
      continues = sameDay && gap >= 0 && gap < profile.breakMinutes * MINUTE_MS && !busyBetween;
    }
    chainSum = continues ? chainSum + minutes : minutes;
    if (chainSum > profile.maxContinuousStudyMinutes) {
      conflicts.push(
        `Học liên tục vượt quá ${profile.maxContinuousStudyMinutes} phút (cần nghỉ ít nhất ${profile.breakMinutes} phút).`,
      );
      break;
    }
    prevEnd = block.endAt;
  }
  return conflicts;
}

function computeDiff(
  oldBlocks: BlockLike[],
  newBlocks: BlockLike[],
  tasks: TaskRow[],
): Array<{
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
}> {
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const usedOld = new Set<number>();
  const items: ReturnType<typeof computeDiff> = [];

  for (const nb of newBlocks) {
    let bestIdx = -1;
    let bestDiff = Number.POSITIVE_INFINITY;
    oldBlocks.forEach((ob, idx) => {
      if (usedOld.has(idx)) return;
      if (ob.taskId !== nb.taskId) return;
      const diff = Math.abs(ob.startAt.getTime() - nb.startAt.getTime()) + Math.abs(ob.endAt.getTime() - nb.endAt.getTime());
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = idx;
      }
    });
    const task = nb.taskId ? taskMap.get(nb.taskId) : undefined;
    if (bestIdx < 0) {
      items.push({
        blockId: nb.id ?? "",
        taskId: nb.taskId,
        taskTitle: task?.title ?? "(Nhiệm vụ đã xóa)",
        subject: task?.subject ?? null,
        status: "NEW",
        fromStartAt: null,
        fromEndAt: null,
        toStartAt: nb.startAt.toISOString(),
        toEndAt: nb.endAt.toISOString(),
        reason: nb.reasonText ?? "Được xếp mới theo thứ tự ưu tiên và deadline.",
      });
    } else {
      usedOld.add(bestIdx);
      const ob = oldBlocks[bestIdx];
      const same = ob.startAt.getTime() === nb.startAt.getTime() && ob.endAt.getTime() === nb.endAt.getTime();
      items.push({
        blockId: nb.id ?? "",
        taskId: nb.taskId,
        taskTitle: task?.title ?? "(Nhiệm vụ đã xóa)",
        subject: task?.subject ?? null,
        status: same ? "KEPT" : "MOVED",
        fromStartAt: ob.startAt.toISOString(),
        fromEndAt: ob.endAt.toISOString(),
        toStartAt: nb.startAt.toISOString(),
        toEndAt: nb.endAt.toISOString(),
        reason: nb.reasonText ?? (same ? "Giữ nguyên khung giờ cũ." : "Được dời để tránh trùng lịch và tối ưu thời gian học."),
      });
    }
  }

  oldBlocks.forEach((ob, idx) => {
    if (usedOld.has(idx)) return;
    const task = ob.taskId ? taskMap.get(ob.taskId) : undefined;
    items.push({
      blockId: ob.id ?? "",
      taskId: ob.taskId,
      taskTitle: task?.title ?? "(Nhiệm vụ đã xóa)",
      subject: task?.subject ?? null,
      status: "REMOVED",
      fromStartAt: ob.startAt.toISOString(),
      fromEndAt: ob.endAt.toISOString(),
      toStartAt: null,
      toEndAt: null,
      reason: "Khối cũ không còn trong lịch đề xuất.",
    });
  });

  return items;
}

async function nextVersionNumber(db: Db, ownerId: string): Promise<number> {
  const agg = await db.scheduleVersion.aggregate({
    where: { ownerId },
    _max: { versionNumber: true },
  });
  return (agg._max.versionNumber ?? 0) + 1;
}

const IDEMPOTENCY_ACTIONS = [
  "CONFIRM_SCHEDULE_VERSION",
  "ROLLBACK_SCHEDULE_VERSION",
  "CREATE_ROLLBACK_DRAFT",
];

function idempotencyFingerprint(payload: Record<string, unknown>): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function confirmFingerprint(input: ConfirmDraftInput): string {
  return idempotencyFingerprint({
    operation: "CONFIRM",
    targetId: input.draftId,
    expectedBaseVersionId: input.expectedBaseVersionId,
    expectedPlanningRevision: input.expectedPlanningRevision,
    acknowledgedWarnings: input.acknowledgedWarnings ?? null,
  });
}

function restoreFingerprint(targetId: string, input: RestoreVersionInput): string {
  return idempotencyFingerprint({
    operation: "RESTORE",
    targetId,
    expectedBaseVersionId: input.expectedBaseVersionId,
    expectedPlanningRevision: input.expectedPlanningRevision,
  });
}

/**
 * Idempotency key is bound to operation+target+payload via a SHA-256 fingerprint
 * stored on the co-transactional ActivityLog (no schema migration needed).
 */
async function findIdempotentReplay(db: Db, ownerId: string, key: string, fingerprint: string) {
  const version = await db.scheduleVersion.findFirst({
    where: { ownerId, idempotencyKey: key },
    include: { blocks: true },
  });
  if (!version) return null;
  const log = await db.activityLog.findFirst({
    where: {
      ownerId,
      entityType: "SCHEDULE_VERSION",
      entityId: version.id,
      action: { in: IDEMPOTENCY_ACTIONS },
    },
    orderBy: { createdAt: "desc" },
  });
  const stored = (log?.afterData as { idempotencyFingerprint?: unknown } | null)?.idempotencyFingerprint;
  if (stored !== fingerprint) {
    throw conflict(
      "Khóa chống trùng đã được dùng cho một thao tác khác. Vui lòng tải lại và thử lại.",
      "IDEMPOTENCY_CONFLICT",
    );
  }
  return version;
}

async function generateExplanations(tasks: EngineTask[], draft: EngineResult) {
  const taskMeta = new Map(tasks.map((t) => [t.id, { title: t.title ?? "", priority: t.priority }]));
  const rule = ruleBasedExplanations(draft, taskMeta);
  const ruleMap = new Map(rule.map((item) => [item.taskId, item.text]));
  const allowed = new Set(tasks.map((t) => t.id));
  const port = getExplanationPort();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        const err = new Error("Explanation deadline exceeded");
        err.name = "TimeoutError";
        reject(err);
      }, 9500);
    });
    const raw = await Promise.race([
      port.explain({
        systemPrompt: buildSystemPrompt(),
        userSummary: buildUserSummary(tasks, draft),
        draft,
        signal: controller.signal,
      }),
      deadline,
    ]);
    const items = validateExplanation(raw, allowed);
    for (const item of items) ruleMap.set(item.taskId, item.text);
    return { byTask: ruleMap, source: "ai" as const, fallbackMessage: null };
  } catch {
    return { byTask: ruleMap, source: "rule_based" as const, fallbackMessage: FALLBACK_MESSAGE };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

type PlanningSnapshot = {
  profile: ProfileRow;
  revision: number;
  tasks: TaskRow[];
  events: EventRow[];
};

type PreparedDraft = {
  result: EngineResult;
  warnings: DraftMeta;
  explanation: Awaited<ReturnType<typeof generateExplanations>>;
  defaultReason: string;
};

async function loadPlanningSnapshot(ownerId: string): Promise<PlanningSnapshot> {
  const profile = await getOrCreateProfile(ownerId);
  const revision = profile.planningStateRevision;
  const [tasks, events] = await Promise.all([
    prisma.task.findMany({ where: { ownerId } }),
    prisma.calendarEvent.findMany({ where: { ownerId } }),
  ]);
  return { profile, revision, tasks, events };
}

async function prepareDraft(snapshot: PlanningSnapshot, now: Date): Promise<PreparedDraft> {
  const { profile, tasks, events } = snapshot;
  const activeTasks = tasks.filter((t) => ACTIVE_TASK_STATUSES.has(t.status));
  const latestDeadline = activeTasks.reduce(
    (max, t) => Math.max(max, t.deadlineAt.getTime()),
    now.getTime() + 60 * MINUTE_MS,
  );
  const windowEnd = new Date(Math.max(latestDeadline, now.getTime() + 60 * MINUTE_MS));
  const occurrences = expandRecurrence(events.map(toEventLike), now, windowEnd, profile.timezone).filter(
    (o) => o.status === "FIXED" || o.status === "LOCKED",
  );
  const busy = occurrences.map((o) => {
    const buffer = o.bufferOverrideMinutes ?? profile.defaultBufferMinutes;
    return {
      start: o.startAt,
      end: o.endAt,
      buffered: true,
      bufferBeforeMinutes: buffer,
      bufferAfterMinutes: buffer,
    };
  });
  const engineTasks: EngineTask[] = activeTasks.map((t) => ({
    id: t.id,
    title: t.title,
    deadlineAt: t.deadlineAt,
    estimatedMinutes: t.estimatedMinutes,
    priority: t.priority,
    createdAt: t.createdAt,
  }));
  const result = planSchedule({
    now,
    windowStart: now,
    windowEnd,
    tasks: engineTasks,
    busy,
    profile: engineProfile(profile),
  });

  const explanation = await generateExplanations(engineTasks, result);
  const defaultReason = "Được xếp theo thứ tự ưu tiên, deadline và khung giờ còn trống.";
  const warnings: DraftMeta = {
    engineWarnings: result.warnings,
    explanationSource: explanation.source,
    fallbackMessage: explanation.fallbackMessage,
  };
  return { result, warnings, explanation, defaultReason };
}

async function insertDraftVersion(
  tx: Prisma.TransactionClient,
  params: {
    ownerId: string;
    versionNumber: number;
    basedOnVersionId: string | null;
    basePlanningRevision: number;
    trigger: string;
    idempotencyKey?: string | null;
    prepared: PreparedDraft;
  },
) {
  const { prepared } = params;
  return tx.scheduleVersion.create({
    data: {
      ownerId: params.ownerId,
      versionNumber: params.versionNumber,
      kind: "DRAFT",
      status: "DRAFT",
      basedOnVersionId: params.basedOnVersionId,
      restoredFromVersionId: null,
      basePlanningRevision: params.basePlanningRevision,
      idempotencyKey: params.idempotencyKey ?? null,
      trigger: params.trigger,
      warnings: prepared.warnings as unknown as Prisma.InputJsonValue,
      conflicts: prepared.result.conflicts as unknown as Prisma.InputJsonValue,
      blocks: {
        create: prepared.result.blocks.map((b) => ({
          ownerId: params.ownerId,
          taskId: b.taskId,
          startAt: b.start,
          endAt: b.end,
          blockStatus: "DRAFT" as const,
          origin: "ENGINE" as const,
          reasonText: prepared.explanation.byTask.get(b.taskId) ?? prepared.defaultReason,
        })),
      },
    },
    include: { blocks: true },
  });
}

type DraftGuard = (
  tx: Prisma.TransactionClient,
  active: { id: string; blocks: Array<{ startAt: Date; endAt: Date }> } | null,
  snapshot: PlanningSnapshot,
) => Promise<"insert" | "skip">;

async function createDraftInternal(
  ownerId: string,
  options: { trigger?: string; now?: Date; idempotencyKey?: string | null },
  guard?: DraftGuard,
): Promise<{
  created: Awaited<ReturnType<typeof insertDraftVersion>>;
  prepared: PreparedDraft;
} | null> {
  const now = options.now ?? new Date();
  const trigger = options.trigger ?? "MANUAL_DRAFT";

  // Optimistic retry keeps AI calls outside the lock while only stamping a revision
  // that matches the snapshot the blocks were actually planned from.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const snapshot = await loadPlanningSnapshot(ownerId);
    const prepared = await prepareDraft(snapshot, now);
    const outcome = await prisma.$transaction(async (tx) => {
      await lockOwner(tx, ownerId);
      const freshProfile = await tx.userProfile.findUniqueOrThrow({ where: { ownerId } });
      if (freshProfile.planningStateRevision !== snapshot.revision) {
        return { kind: "retry" as const };
      }
      const currentActive = await tx.scheduleVersion.findFirst({
        where: { ownerId, status: "ACTIVE" },
        orderBy: { versionNumber: "desc" },
        include: { blocks: true },
      });
      if (guard && (await guard(tx, currentActive, snapshot)) === "skip") {
        return { kind: "skip" as const };
      }
      if (trigger === "MANUAL_DRAFT") {
        const dayStart = startOfLocalDay(now, freshProfile.timezone);
        const dayEnd = addLocalDays(dayStart, 1, freshProfile.timezone);
        const used = await tx.scheduleVersion.count({
          where: {
            ownerId,
            trigger: "MANUAL_DRAFT",
            createdAt: { gte: dayStart, lt: dayEnd },
          },
        });
        if (used >= DRAFT_DAILY_QUOTA) {
          throw new AppError(
            429,
            "RATE_LIMITED",
            "Bạn đã tạo đề xuất khá nhiều lần trong ngày hôm nay (tối đa 20 lần/ngày). Vui lòng thử lại vào ngày mai.",
          );
        }
      }
      const versionNumber = await nextVersionNumber(tx, ownerId);
      const created = await insertDraftVersion(tx, {
        ownerId,
        versionNumber,
        basedOnVersionId: currentActive?.id ?? null,
        basePlanningRevision: snapshot.revision,
        trigger,
        idempotencyKey: options.idempotencyKey ?? null,
        prepared,
      });
      return { kind: "created" as const, created };
    });
    if (outcome.kind === "skip") return null;
    if (outcome.kind === "created") return { created: outcome.created, prepared };
  }
  throw conflict("Dữ liệu lịch vừa thay đổi trong lúc tạo đề xuất. Vui lòng thử lại.", "STALE_DRAFT");
}

export async function createDraft(
  ownerId: string,
  options: { trigger?: string; now?: Date; idempotencyKey?: string | null } = {},
) {
  const result = await createDraftInternal(ownerId, options);
  if (!result) throw conflict("Dữ liệu lịch vừa thay đổi trong lúc tạo đề xuất. Vui lòng thử lại.", "STALE_DRAFT");
  const { created, prepared } = result;
  return {
    draft: serializeVersion(created),
    basedOnVersionId: created.basedOnVersionId,
    profileRevision: created.basePlanningRevision,
    meta: prepared.warnings,
  };
}

export async function getDraftView(ownerId: string, draftId?: string) {
  const profile = await getOrCreateProfile(ownerId);
  const active = await prisma.scheduleVersion.findFirst({
    where: { ownerId, status: "ACTIVE" },
    orderBy: { versionNumber: "desc" },
    include: { blocks: true },
  });
  const draft = draftId
    ? await prisma.scheduleVersion.findFirst({
        where: { id: draftId, ownerId },
        include: { blocks: true },
      })
    : await prisma.scheduleVersion.findFirst({
        where: { ownerId, status: "DRAFT" },
        orderBy: { versionNumber: "desc" },
        include: { blocks: true },
      });
  if (draftId && !draft) throw notFound("Không tìm thấy bản nháp.");
  const tasks = await prisma.task.findMany({ where: { ownerId } });
  return {
    active: active ? serializeVersion(active) : null,
    draft: draft ? serializeVersion(draft) : null,
    diff:
      draft && draft.kind === "DRAFT"
        ? computeDiff(active?.blocks ?? [], draft.blocks, tasks)
        : [],
    profileRevision: profile.planningStateRevision,
    timezone: profile.timezone,
  };
}

export async function updateDraft(ownerId: string, input: PatchDraftInput) {
  await prisma.$transaction(async (tx) => {
    await lockOwner(tx, ownerId);
    const draft = await tx.scheduleVersion.findFirst({
      where: { id: input.draftId, ownerId },
      include: { blocks: true },
    });
    if (!draft) throw notFound("Không tìm thấy bản nháp.");
    if (draft.status !== "DRAFT" || draft.kind !== "DRAFT") {
      throw conflict("Bản nháp này không còn ở trạng thái có thể chỉnh sửa.", "DRAFT_NOT_EDITABLE");
    }
    const blockMap = new Map(draft.blocks.map((b) => [b.id, b]));
    for (const edit of input.edits) {
      if (!blockMap.has(edit.blockId)) throw notFound("Không tìm thấy khối trong bản nháp.");
    }
    const editMap = new Map(input.edits.map((e) => [e.blockId, e]));
    const changedEdits = input.edits.filter((e) => {
      const existing = blockMap.get(e.blockId)!;
      return (
        e.startAt.getTime() !== existing.startAt.getTime() ||
        e.endAt.getTime() !== existing.endAt.getTime()
      );
    });
    const merged = draft.blocks.map((b) => {
      const edit = editMap.get(b.id);
      return edit
        ? { id: b.id, taskId: b.taskId, startAt: edit.startAt, endAt: edit.endAt, origin: b.origin, reasonText: b.reasonText }
        : { id: b.id, taskId: b.taskId, startAt: b.startAt, endAt: b.endAt, origin: b.origin, reasonText: b.reasonText };
    });
    const [profile, tasks, events] = await Promise.all([
      tx.userProfile.findUniqueOrThrow({ where: { ownerId } }),
      tx.task.findMany({ where: { ownerId } }),
      tx.calendarEvent.findMany({ where: { ownerId } }),
    ]);
    const violations = validateBlocks({
      blocks: merged,
      profile,
      tasks,
      events,
      requireFuture: true,
      requireFutureForIds: new Set(changedEdits.map((e) => e.blockId)),
    });
    if (violations.length > 0) {
      throw new AppError(
        409,
        "DRAFT_CONSTRAINT_VIOLATION",
        `Không thể cập nhật bản nháp: ${violations.join(" ")}`,
      );
    }
    for (const edit of changedEdits) {
      const existing = blockMap.get(edit.blockId)!;
      const note = existing.reasonText
        ? `${existing.reasonText} (đã chỉnh tay)`
        : "Đã chỉnh tay bởi người dùng.";
      await tx.scheduleBlock.updateMany({
        where: { id: edit.blockId, versionId: draft.id, ownerId },
        data: {
          startAt: edit.startAt,
          endAt: edit.endAt,
          origin: "USER_MANUAL",
          isManuallyEdited: true,
          reasonText: note,
        },
      });
    }
  });
  return getDraftView(ownerId, input.draftId);
}

export async function confirmDraft(ownerId: string, input: ConfirmDraftInput) {
  const fingerprint = confirmFingerprint(input);
  type TxResult = { kind: "stale" } | { kind: "ok"; versionId: string; replayed: boolean };

  let result: TxResult;
  try {
    result = await prisma.$transaction(async (tx) => {
      await lockOwner(tx, ownerId);
      const replay = await findIdempotentReplay(tx, ownerId, input.idempotencyKey, fingerprint);
      if (replay) return { kind: "ok", versionId: replay.id, replayed: true } as TxResult;

      const draft = await tx.scheduleVersion.findFirst({
        where: { id: input.draftId, ownerId },
        include: { blocks: true },
      });
      if (!draft) throw notFound("Không tìm thấy bản nháp.");
      if (draft.kind !== "DRAFT" || draft.status !== "DRAFT") {
        throw conflict(
          "Bản nháp này đã được xử lý hoặc không còn hợp lệ. Vui lòng tạo bản nháp mới.",
          draft.status === "STALE" ? "STALE_DRAFT" : "DRAFT_ALREADY_PROCESSED",
        );
      }
      const profile = await tx.userProfile.findUniqueOrThrow({ where: { ownerId } });
      const revision = profile.planningStateRevision;
      const active = await tx.scheduleVersion.findFirst({
        where: { ownerId, status: "ACTIVE" },
        orderBy: { versionNumber: "desc" },
      });
      const stale =
        input.expectedBaseVersionId !== (active?.id ?? null) ||
        input.expectedPlanningRevision !== revision ||
        draft.basePlanningRevision !== revision ||
        draft.basedOnVersionId !== (active?.id ?? null);
      if (stale) return { kind: "stale" } as TxResult;

      const meta = parseMeta(draft.warnings);
      const draftConflicts = Array.isArray(draft.conflicts) ? draft.conflicts : [];
      const needsAck = meta.engineWarnings.length > 0 || draftConflicts.length > 0;
      if (needsAck && input.acknowledgedWarnings !== true) {
        throw conflict(
          "Bản nháp có cảnh báo/xung đột cần bạn xác nhận trước khi áp dụng.",
          "ACKNOWLEDGEMENT_REQUIRED",
        );
      }

      const [tasks, events] = await Promise.all([
        tx.task.findMany({ where: { ownerId } }),
        tx.calendarEvent.findMany({ where: { ownerId } }),
      ]);
      const violations = validateBlocks({
        blocks: draft.blocks,
        profile,
        tasks,
        events,
      });
      if (violations.length > 0) {
        throw conflict(
          `Không thể áp dụng bản nháp vì vi phạm ràng buộc: ${violations.join(" ")}`,
          "DRAFT_CONSTRAINT_VIOLATION",
        );
      }

      const claimed = await tx.scheduleVersion.updateMany({
        where: { id: draft.id, ownerId, status: "DRAFT" },
        data: { status: "ARCHIVED" },
      });
      if (claimed.count !== 1) {
        throw conflict("Bản nháp này đã được xử lý ở nơi khác.", "DRAFT_ALREADY_PROCESSED");
      }
      if (active) {
        await tx.scheduleVersion.update({
          where: { id: active.id },
          data: { status: "ARCHIVED" },
        });
      }
      const versionNumber = await nextVersionNumber(tx, ownerId);
      const restoredFrom = draft.restoredFromVersionId;
      let restoredFromNumber: number | null = null;
      if (restoredFrom) {
        const target = await tx.scheduleVersion.findFirst({
          where: { id: restoredFrom, ownerId },
          select: { versionNumber: true },
        });
        restoredFromNumber = target?.versionNumber ?? null;
      }
      const created = await tx.scheduleVersion.create({
        data: {
          ownerId,
          versionNumber,
          kind: "ACTIVE_SNAPSHOT",
          status: "ACTIVE",
          basedOnVersionId: active?.id ?? null,
          restoredFromVersionId: restoredFrom,
          basePlanningRevision: revision,
          idempotencyKey: input.idempotencyKey,
          trigger: restoredFrom ? "ROLLBACK" : "CONFIRM",
          warnings: (draft.warnings ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          conflicts: (draft.conflicts ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          acknowledgedWarnings: needsAck
            ? ({
                acknowledged: true,
                at: new Date().toISOString(),
                warnings: meta.engineWarnings,
                conflicts: draftConflicts,
              } as Prisma.InputJsonValue)
            : input.acknowledgedWarnings
              ? ({ acknowledged: true, at: new Date().toISOString() } as Prisma.InputJsonValue)
              : undefined,
          confirmedAt: new Date(),
          blocks: {
            create: draft.blocks.map((b) => ({
              ownerId,
              taskId: b.taskId,
              startAt: b.startAt,
              endAt: b.endAt,
              blockStatus: "ACTIVE" as const,
              origin: b.origin,
              isManuallyEdited: b.isManuallyEdited,
              reasonText: b.reasonText,
            })),
          },
        },
        include: { blocks: true },
      });
      await appendActivityLog(tx, {
        ownerId,
        actorType: "USER",
        action: restoredFrom ? "ROLLBACK_SCHEDULE_VERSION" : "CONFIRM_SCHEDULE_VERSION",
        entityType: "SCHEDULE_VERSION",
        entityId: created.id,
        beforeData: { activeVersionId: active?.id ?? null, activeVersionNumber: active?.versionNumber ?? null },
        afterData: {
          versionId: created.id,
          versionNumber: created.versionNumber,
          restoredFromVersionId: restoredFrom,
          draftId: draft.id,
          idempotencyFingerprint: fingerprint,
        },
        reason: restoredFrom
          ? `Khôi phục từ #${restoredFromNumber ?? "?"}`
          : "Người dùng xác nhận bản nháp.",
      });
      await createNotification(tx, {
        ownerId,
        type: "SCHEDULE_CHANGE",
        title: restoredFrom ? "Đã khôi phục lịch học" : "Đã áp dụng lịch học mới",
        body: restoredFrom
          ? `Đã khôi phục từ phiên bản #${restoredFromNumber ?? "?"} sang phiên bản mới #${created.versionNumber}.`
          : `Lịch học mới #${created.versionNumber} đã được áp dụng. Bạn có thể xem lịch sử để khôi phục phiên bản cũ.`,
      });
      return { kind: "ok", versionId: created.id, replayed: false } as TxResult;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await findIdempotentReplay(prisma, ownerId, input.idempotencyKey, fingerprint);
      if (existing) return { version: serializeVersion(existing), replayed: true };
    }
    throw error;
  }

  if (result.kind === "stale") {
    await prisma.$transaction(async (tx) => {
      await lockOwner(tx, ownerId);
      await tx.scheduleVersion.updateMany({
        where: { id: input.draftId, ownerId, status: "DRAFT" },
        data: { status: "STALE" },
      });
    });
    throw conflict(
      "Bản nháp này đã cũ vì lịch hoặc dữ liệu nền đã thay đổi. Lịch hiện tại của bạn vẫn được giữ nguyên. Vui lòng tạo lại bản nháp mới.",
      "STALE_DRAFT",
    );
  }
  const created = await prisma.scheduleVersion.findFirstOrThrow({
    where: { id: result.versionId, ownerId },
    include: { blocks: true },
  });
  return { version: serializeVersion(created), replayed: result.replayed };
}

export async function listVersions(ownerId: string) {
  const [profile, versions, tasks, events] = await Promise.all([
    getOrCreateProfile(ownerId),
    prisma.scheduleVersion.findMany({
      where: { ownerId, kind: "ACTIVE_SNAPSHOT" },
      orderBy: { versionNumber: "desc" },
      include: { blocks: true },
    }),
    prisma.task.findMany({ where: { ownerId } }),
    prisma.calendarEvent.findMany({ where: { ownerId } }),
  ]);
  const active = versions.find((v) => v.status === "ACTIVE") ?? null;
  const numberById = new Map(versions.map((v) => [v.id, v.versionNumber]));
  return {
    activeVersionId: active?.id ?? null,
    profileRevision: profile.planningStateRevision,
    versions: versions.map((v) => {
      const serialized = serializeVersion(v);
      const conflicts = v.blocks.length === 0
        ? ["Phiên bản không có khối học nào để khôi phục."]
        : validateBlocks({ blocks: v.blocks, profile, tasks, events });
      const restoredFromNumber = v.restoredFromVersionId
        ? numberById.get(v.restoredFromVersionId) ?? null
        : null;
      return {
        ...serialized,
        label:
          restoredFromNumber !== null
            ? `#${v.versionNumber} — Khôi phục từ #${restoredFromNumber}`
            : `#${v.versionNumber}`,
        restoredFromVersionNumber: restoredFromNumber,
        restorable: v.status !== "ACTIVE" && conflicts.length === 0,
        conflictReasons: conflicts,
        blockCount: v.blocks.length,
      };
    }),
  };
}

type RestoreOutcome = {
  status: "draft" | "restored";
  version: SerializedVersion;
  replayed: boolean;
};

export async function restoreVersion(
  ownerId: string,
  targetId: string,
  input: RestoreVersionInput,
): Promise<RestoreOutcome> {
  const fingerprint = restoreFingerprint(targetId, input);
  try {
    return await prisma.$transaction(async (tx): Promise<RestoreOutcome> => {
      await lockOwner(tx, ownerId);
      const replay = await findIdempotentReplay(tx, ownerId, input.idempotencyKey, fingerprint);
      if (replay) {
        return {
          status: replay.kind === "DRAFT" ? "draft" : "restored",
          version: serializeVersion(replay),
          replayed: true,
        };
      }

      const profile = await tx.userProfile.findUniqueOrThrow({ where: { ownerId } });
      const active = await tx.scheduleVersion.findFirst({
        where: { ownerId, status: "ACTIVE" },
        orderBy: { versionNumber: "desc" },
      });
      const target = await tx.scheduleVersion.findFirst({
        where: { id: targetId, ownerId },
        include: { blocks: true },
      });
      if (!target) throw notFound("Không tìm thấy phiên bản cần khôi phục.");
      if (
        input.expectedPlanningRevision !== profile.planningStateRevision ||
        input.expectedBaseVersionId !== (active?.id ?? null)
      ) {
        throw conflict(
          "Dữ liệu lịch đã thay đổi trong lúc bạn thao tác. Vui lòng tải lại lịch sử rồi thử lại.",
          "STALE_DRAFT",
        );
      }
      if (target.id === active?.id || target.status === "ACTIVE") {
        throw conflict("Phiên bản này đang được áp dụng, không cần khôi phục.", "ALREADY_ACTIVE");
      }
      const [tasks, events] = await Promise.all([
        tx.task.findMany({ where: { ownerId } }),
        tx.calendarEvent.findMany({ where: { ownerId } }),
      ]);
      const violations =
        target.blocks.length === 0
          ? ["Phiên bản không có khối học nào để khôi phục."]
          : validateBlocks({ blocks: target.blocks, profile, tasks, events });

      if (violations.length > 0) {
        const versionNumber = await nextVersionNumber(tx, ownerId);
        const created = await tx.scheduleVersion.create({
          data: {
            ownerId,
            versionNumber,
            kind: "DRAFT",
            status: "DRAFT",
            basedOnVersionId: active?.id ?? null,
            restoredFromVersionId: target.id,
            basePlanningRevision: profile.planningStateRevision,
            idempotencyKey: input.idempotencyKey,
            trigger: "ROLLBACK_CONFLICT",
            warnings: {
              engineWarnings: [],
              explanationSource: "rule_based",
              fallbackMessage: null,
            } as unknown as Prisma.InputJsonValue,
            conflicts: violations.map((reason) => ({ code: "RESTORE_CONFLICT", reason })) as unknown as Prisma.InputJsonValue,
            blocks: {
              create: target.blocks.map((b) => ({
                ownerId,
                taskId: b.taskId,
                startAt: b.startAt,
                endAt: b.endAt,
                blockStatus: "DRAFT" as const,
                origin: b.origin,
                isManuallyEdited: b.isManuallyEdited,
                reasonText: b.reasonText,
              })),
            },
          },
          include: { blocks: true },
        });
        await appendActivityLog(tx, {
          ownerId,
          actorType: "USER",
          action: "CREATE_ROLLBACK_DRAFT",
          entityType: "SCHEDULE_VERSION",
          entityId: created.id,
          beforeData: { targetVersionId: target.id, targetVersionNumber: target.versionNumber },
          afterData: {
            draftId: created.id,
            versionNumber: created.versionNumber,
            targetId: target.id,
            idempotencyFingerprint: fingerprint,
          },
          reason: `Khôi phục từ #${target.versionNumber} cần xem trước do xung đột.`,
        });
        await createNotification(tx, {
          ownerId,
          type: "SCHEDULE_CHANGE",
          title: "Cần xem trước trước khi khôi phục lịch",
          body: `Không thể khôi phục trực tiếp từ #${target.versionNumber} vì lịch/dữ liệu hiện tại đã thay đổi. Hệ thống đã tạo bản nháp khôi phục để bạn xem trước.`,
        });
        return { status: "draft", version: serializeVersion(created), replayed: false };
      }

      if (active) {
        await tx.scheduleVersion.update({
          where: { id: active.id },
          data: { status: "ARCHIVED" },
        });
      }
      const versionNumber = await nextVersionNumber(tx, ownerId);
      const created = await tx.scheduleVersion.create({
        data: {
          ownerId,
          versionNumber,
          kind: "ACTIVE_SNAPSHOT",
          status: "ACTIVE",
          basedOnVersionId: active?.id ?? null,
          restoredFromVersionId: target.id,
          basePlanningRevision: profile.planningStateRevision,
          idempotencyKey: input.idempotencyKey,
          trigger: "ROLLBACK",
          warnings: (target.warnings ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          conflicts: (target.conflicts ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          confirmedAt: new Date(),
          blocks: {
            create: target.blocks.map((b) => ({
              ownerId,
              taskId: b.taskId,
              startAt: b.startAt,
              endAt: b.endAt,
              blockStatus: "ACTIVE" as const,
              origin: b.origin,
              isManuallyEdited: b.isManuallyEdited,
              reasonText: b.reasonText,
            })),
          },
        },
        include: { blocks: true },
      });
      await appendActivityLog(tx, {
        ownerId,
        actorType: "USER",
        action: "ROLLBACK_SCHEDULE_VERSION",
        entityType: "SCHEDULE_VERSION",
        entityId: created.id,
        beforeData: { activeVersionId: active?.id ?? null, activeVersionNumber: active?.versionNumber ?? null },
        afterData: {
          versionId: created.id,
          versionNumber: created.versionNumber,
          restoredFromVersionId: target.id,
          restoredFromVersionNumber: target.versionNumber,
          idempotencyFingerprint: fingerprint,
        },
        reason: `Khôi phục từ #${target.versionNumber}`,
      });
      await createNotification(tx, {
        ownerId,
        type: "SCHEDULE_CHANGE",
        title: "Đã khôi phục lịch học",
        body: `Đã khôi phục từ #${target.versionNumber} sang phiên bản mới #${created.versionNumber}. Phiên bản trước đó vẫn nằm trong lịch sử.`,
      });
      return { status: "restored", version: serializeVersion(created), replayed: false };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await findIdempotentReplay(prisma, ownerId, input.idempotencyKey, fingerprint);
      if (existing) {
        return {
          status: existing.kind === "DRAFT" ? "draft" : "restored",
          version: serializeVersion(existing),
          replayed: true,
        };
      }
    }
    throw error;
  }
}

function hasBufferedConflict(
  blocks: Array<{ startAt: Date; endAt: Date }>,
  events: EventRow[],
  profile: ProfileRow,
): boolean {
  if (blocks.length === 0) return false;
  // Precedence: event buffer_override_minutes > profile default > schema fallback 15.
  const maxBufferMinutes = events.reduce(
    (max, e) => Math.max(max, e.bufferOverrideMinutes ?? profile.defaultBufferMinutes ?? 15),
    0,
  );
  const rangeStart = new Date(
    Math.min(...blocks.map((b) => b.startAt.getTime())) - maxBufferMinutes * MINUTE_MS,
  );
  const rangeEnd = new Date(
    Math.max(...blocks.map((b) => b.endAt.getTime())) + maxBufferMinutes * MINUTE_MS,
  );
  const occurrences = expandRecurrence(
    events.map(toEventLike),
    rangeStart,
    rangeEnd,
    profile.timezone,
  ).filter((o) => o.status === "FIXED" || o.status === "LOCKED");
  return occurrences.some((o) => {
    const buffer = (o.bufferOverrideMinutes ?? profile.defaultBufferMinutes ?? 15) * MINUTE_MS;
    const start = o.startAt.getTime() - buffer;
    const end = o.endAt.getTime() + buffer;
    return blocks.some((b) => start < b.endAt.getTime() && end > b.startAt.getTime());
  });
}

/**
 * TC-18: an unexpected fixed event (including any weekly occurrence/exception)
 * that overlaps ACTIVE blocks only creates a fresh DRAFT + notification for
 * review; ACTIVE is never overwritten here. Dedupe and insertion are serialized
 * per owner so concurrent calendar mutations cannot create two conflict drafts.
 */
export async function maybeCreateConflictDraft(ownerId: string): Promise<void> {
  try {
    const active = await prisma.scheduleVersion.findFirst({
      where: { ownerId, status: "ACTIVE" },
      orderBy: { versionNumber: "desc" },
      include: { blocks: true },
    });
    if (!active || active.blocks.length === 0) return;
    const profile = await getOrCreateProfile(ownerId);
    const events = await prisma.calendarEvent.findMany({ where: { ownerId } });
    if (!hasBufferedConflict(active.blocks, events, profile)) return;
    const existingDraft = await prisma.scheduleVersion.findFirst({
      where: {
        ownerId,
        status: "DRAFT",
        trigger: "EVENT_CONFLICT",
        basedOnVersionId: active.id,
      },
      select: { id: true },
    });
    if (existingDraft) return;

    const created = await createDraftInternal(
      ownerId,
      { trigger: "EVENT_CONFLICT" },
      async (tx, currentActive, snapshot) => {
        if (!currentActive || currentActive.blocks.length === 0) return "skip";
        const duplicate = await tx.scheduleVersion.findFirst({
          where: {
            ownerId,
            status: "DRAFT",
            trigger: "EVENT_CONFLICT",
            basedOnVersionId: currentActive.id,
          },
          select: { id: true },
        });
        if (duplicate) return "skip";
        return hasBufferedConflict(currentActive.blocks, snapshot.events, snapshot.profile)
          ? "insert"
          : "skip";
      },
    );
    if (!created) return;
    await createNotification(prisma, {
      ownerId,
      type: "SCHEDULE_CONFLICT",
      title: "Có lịch đột xuất trùng giờ học",
      body: "EduMind đã tạo bản nháp điều chỉnh để bạn xem trước. Lịch hiện tại chưa thay đổi cho đến khi bạn xác nhận.",
    });
  } catch (error) {
    console.warn("[edumind] conflict draft hook failed", error instanceof Error ? error.message : error);
  }
}

/** Type-only reference so profile update input stays documented next to revision logic. */
export type PlannerProfileInput = UpdateProfileInput;
