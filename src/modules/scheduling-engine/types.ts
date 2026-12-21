export type Priority = "LOW" | "MEDIUM" | "HIGH";

export interface Interval {
  start: Date;
  end: Date;
}

/**
 * A blocked interval. `buffered` is true for FIXED/LOCKED events, which get
 * transition buffer on both sides. Sleep and locked active-study blocks do not.
 */
export interface BusyInterval extends Interval {
  buffered?: boolean;
  bufferBeforeMinutes?: number;
  bufferAfterMinutes?: number;
}

export interface EngineTask {
  id: string;
  title?: string;
  deadlineAt: Date;
  estimatedMinutes: number;
  priority: Priority;
  createdAt: Date;
}

export interface EngineProfile {
  timezone: string;
  sleepStart: string; // "HH:mm"
  sleepEnd: string; // "HH:mm"
  defaultBufferMinutes: number;
  maxContinuousStudyMinutes: number;
  breakMinutes: number;
  minChunkMinutes: number;
}

export interface EngineInput {
  now: Date;
  windowStart: Date;
  windowEnd: Date;
  tasks: EngineTask[];
  /** FIXED/LOCKED/active locked blocks. Sleep windows are added from profile. */
  busy: BusyInterval[];
  profile: EngineProfile;
}

export interface PlannedBlock {
  taskId: string;
  start: Date;
  end: Date;
  minutes: number;
  origin: "ENGINE";
}

export interface Conflict {
  taskId: string;
  unscheduledMinutes: number;
  reason: string;
}

export type WarningCode =
  | "DAILY_LOAD_WARNING"
  | "DAILY_LOAD_STRONG_WARNING"
  | "SLEEP_SHORTER_THAN_6H";

export interface EngineWarning {
  code: WarningCode;
  dateKey?: string;
  message: string;
}

export interface EngineResult {
  blocks: PlannedBlock[];
  conflicts: Conflict[];
  warnings: EngineWarning[];
}
