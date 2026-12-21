/**
 * Sprint 2 planner seams — interfaces only. No LLM SDK, no DB writes for planner
 * in Sprint 1 (see EM-BUILD-001 scope).
 */
import type { EngineInput, EngineResult } from "@/modules/scheduling-engine/types";

/** Isolated LLM seam. Implementations must split system/user messages, validate output schema + length, and fail fast (<10s, 1 retry). */
export interface IExplanationPort {
  explain(input: {
    systemPrompt: string;
    userSummary: string;
    draft: EngineResult;
    signal?: AbortSignal;
  }): Promise<Array<{ taskId: string; text: string }>>;
}

export interface ScheduleVersionSnapshot {
  id: string;
  ownerId: string;
  versionNumber: number;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED" | "STALE" | "CONFLICT";
  basedOnVersionId: string | null;
  restoredFromVersionId: string | null;
  basePlanningRevision: number;
  idempotencyKey: string | null;
  blocks: Array<{ taskId: string | null; startAt: Date; endAt: Date; origin: "ENGINE" | "USER_MANUAL" }>;
}

export interface IScheduleVersionRepo {
  findActive(ownerId: string): Promise<ScheduleVersionSnapshot | null>;
  /** Atomic: DRAFT check + stale check + activate + archive previous + revision-aware. */
  confirmDraft(input: {
    ownerId: string;
    draftId: string;
    expectedBaseVersionId: string | null;
    expectedPlanningRevision: number;
    idempotencyKey: string;
  }): Promise<ScheduleVersionSnapshot>;
  rollbackToVersion(input: {
    ownerId: string;
    targetVersionId: string;
    expectedPlanningRevision: number;
  }): Promise<ScheduleVersionSnapshot>;
}

export interface IActivityLogRepo {
  append(entry: {
    ownerId: string;
    actorType: "USER" | "SYSTEM" | "AI_PLANNER";
    action: string;
    entityType: string;
    entityId?: string | null;
    beforeData?: unknown;
    afterData?: unknown;
    reason?: string | null;
  }): Promise<void>;
}

export interface INotificationPort {
  create(input: {
    ownerId: string;
    type: string;
    title: string;
    body: string;
    scheduledAt?: Date | null;
  }): Promise<{ id: string }>;
}

/** Compile-time reference so the engine input type stays wired to the planner seam. */
export type PlannerEngineInput = EngineInput;
