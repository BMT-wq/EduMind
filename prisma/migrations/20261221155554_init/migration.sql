-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('TODO', 'IN_PROGRESS', 'DONE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "Priority" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "TaskSource" AS ENUM ('MANUAL');

-- CreateEnum
CREATE TYPE "CalendarEventType" AS ENUM ('CLASS', 'WORK', 'PERSONAL_FIXED', 'SLEEP', 'MEAL', 'OTHER_LOCKED');

-- CreateEnum
CREATE TYPE "CalendarEventStatus" AS ENUM ('FIXED', 'LOCKED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ScheduleVersionKind" AS ENUM ('DRAFT', 'ACTIVE_SNAPSHOT');

-- CreateEnum
CREATE TYPE "ScheduleVersionStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED', 'STALE', 'CONFLICT');

-- CreateEnum
CREATE TYPE "ScheduleBlockStatus" AS ENUM ('DRAFT', 'ACTIVE', 'COMPLETED', 'MISSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "BlockOrigin" AS ENUM ('ENGINE', 'USER_MANUAL');

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('USER', 'SYSTEM', 'AI_PLANNER');

-- CreateTable
CREATE TABLE "user" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_profile" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "displayName" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    "sleepStart" TEXT NOT NULL DEFAULT '23:00',
    "sleepEnd" TEXT NOT NULL DEFAULT '06:00',
    "preferredStudyWindows" JSONB,
    "subjects" JSONB,
    "goals" TEXT,
    "defaultBufferMinutes" INTEGER NOT NULL DEFAULT 15,
    "maxContinuousStudyMinutes" INTEGER NOT NULL DEFAULT 90,
    "breakMinutes" INTEGER NOT NULL DEFAULT 10,
    "minChunkMinutes" INTEGER NOT NULL DEFAULT 30,
    "maxTaskMinutes" INTEGER NOT NULL DEFAULT 2400,
    "dailyLoadWarningHours" INTEGER NOT NULL DEFAULT 8,
    "dailyLoadStrongWarningHours" INTEGER NOT NULL DEFAULT 10,
    "planningStateRevision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "subject" TEXT,
    "deadlineAt" TIMESTAMP(3) NOT NULL,
    "estimatedMinutes" INTEGER NOT NULL,
    "priority" "Priority" NOT NULL DEFAULT 'MEDIUM',
    "status" "TaskStatus" NOT NULL DEFAULT 'TODO',
    "source" "TaskSource" NOT NULL DEFAULT 'MANUAL',
    "completedAt" TIMESTAMP(3),
    "actualMinutes" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calendar_event" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "recurrenceParentId" UUID,
    "originalStartAt" TIMESTAMP(3),
    "isExceptionCancelled" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT NOT NULL,
    "type" "CalendarEventType" NOT NULL,
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "bufferOverrideMinutes" INTEGER,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "recurrenceRule" TEXT,
    "status" "CalendarEventStatus" NOT NULL DEFAULT 'FIXED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "calendar_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_version" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "kind" "ScheduleVersionKind" NOT NULL,
    "status" "ScheduleVersionStatus" NOT NULL,
    "basedOnVersionId" UUID,
    "restoredFromVersionId" UUID,
    "basePlanningRevision" INTEGER NOT NULL,
    "idempotencyKey" TEXT,
    "trigger" TEXT NOT NULL,
    "warnings" JSONB,
    "conflicts" JSONB,
    "acknowledgedWarnings" JSONB,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "schedule_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_block" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "taskId" UUID,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "blockStatus" "ScheduleBlockStatus" NOT NULL DEFAULT 'DRAFT',
    "origin" "BlockOrigin" NOT NULL DEFAULT 'ENGINE',
    "isManuallyEdited" BOOLEAN NOT NULL DEFAULT false,
    "reasonText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "schedule_block_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_log" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "actorType" "ActorType" NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" UUID,
    "beforeData" JSONB,
    "afterData" JSONB,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_session" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_token" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_token_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");

-- CreateIndex
CREATE UNIQUE INDEX "user_profile_ownerId_key" ON "user_profile"("ownerId");

-- CreateIndex
CREATE INDEX "task_ownerId_status_idx" ON "task"("ownerId", "status");

-- CreateIndex
CREATE INDEX "calendar_event_ownerId_startAt_idx" ON "calendar_event"("ownerId", "startAt");

-- CreateIndex
CREATE UNIQUE INDEX "calendar_event_exception_unique" ON "calendar_event"("ownerId", "recurrenceParentId", "originalStartAt");

-- CreateIndex
CREATE UNIQUE INDEX "schedule_version_number_unique" ON "schedule_version"("ownerId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "schedule_version_idempotency_unique" ON "schedule_version"("ownerId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "schedule_block_ownerId_versionId_idx" ON "schedule_block"("ownerId", "versionId");

-- CreateIndex
CREATE INDEX "notification_ownerId_status_idx" ON "notification"("ownerId", "status");

-- CreateIndex
CREATE INDEX "activity_log_ownerId_createdAt_idx" ON "activity_log"("ownerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_session_tokenHash_key" ON "refresh_session"("tokenHash");

-- CreateIndex
CREATE INDEX "refresh_session_ownerId_idx" ON "refresh_session"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_token_tokenHash_key" ON "password_reset_token"("tokenHash");

-- CreateIndex
CREATE INDEX "password_reset_token_ownerId_idx" ON "password_reset_token"("ownerId");

-- AddForeignKey
ALTER TABLE "user_profile" ADD CONSTRAINT "user_profile_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task" ADD CONSTRAINT "task_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_event" ADD CONSTRAINT "calendar_event_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_event" ADD CONSTRAINT "calendar_event_recurrenceParentId_fkey" FOREIGN KEY ("recurrenceParentId") REFERENCES "calendar_event"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_version" ADD CONSTRAINT "schedule_version_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_block" ADD CONSTRAINT "schedule_block_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_block" ADD CONSTRAINT "schedule_block_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "schedule_version"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_block" ADD CONSTRAINT "schedule_block_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "task"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_log" ADD CONSTRAINT "activity_log_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_session" ADD CONSTRAINT "refresh_session_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_token" ADD CONSTRAINT "password_reset_token_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
