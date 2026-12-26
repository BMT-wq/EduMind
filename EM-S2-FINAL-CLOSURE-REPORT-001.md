# EM-S2-FINAL-CLOSURE-REPORT-001

## A. Executive Summary
- Sprint 2 scope (per command): planner draft/confirm/restore flow hardening, recurrence/buffer handling, idempotency/race safety, rate-limit/trusted-proxy hardening, notification error handling, E2E conflict collector, and Sprint 2 closure evidence.
- Completed in this closure pass (evidence gathered, no production code changed):
  - Verified the 9 listed Sprint 2 findings against current source and tests.
  - Ran regression `tests/scheduling-engine/qa-fixes.test.ts` (PASS, 8/8).
  - Ran full `npm test` (PASS, 11 files / 95 tests).
  - Ran `npx tsc --noEmit` (EXIT=0) and `npm run build` (EXIT=0).
  - Checked `prisma migrate status` (up to date, 2 migrations).
  - Cleaned only the 4 E2E test accounts from the latest Runtime Verification run (exact IDs) and verified post-cleanup counts = 0.
  - Performed security/config checks (`TRUST_PROXY` docs/contract, no `X-Real-IP` usage, no `dangerouslySetInnerHTML` in `src`).
- Still outstanding / blocked:
  - E2E was **not rerun in this closure session**. Existing evidence only: `test-results/.last-run.json` reports `{"status":"passed","failedTests":[]}` (read this session). No raw Playwright terminal log was produced in this session.
  - 10 older `*@test.edumind.local` E2E accounts remain in DB (older runs, not the latest Runtime Verification run). Not deleted because command allows deleting only data from the latest E2E Runtime Verification run.
  - Git working tree contains many uncommitted Sprint 2 changes and untracked files (see Section F). No commit/push performed.
- Sprint close readiness: **NOT READY FOR GATE PASS DECLARATION BY DEV**. Developer recommendation is below; Independent QA must make final Gate decision.

## B. Finding Closure Matrix

| # | Finding | Source evidence (current) | Test evidence | Status | Remaining risk |
|---|---|---|---|---|---|
| 1 | Snapshot consistency / serialization | `src/modules/planner/service.ts:594-646` `createDraftInternal` loads snapshot, prepares draft outside lock, then `lockOwner` tx checks `freshProfile.planningStateRevision !== snapshot.revision` and retries (`kind:"retry"` up to 3 attempts); inserts draft with `basePlanningRevision: snapshot.revision` (631-639). `serializeVersion` returns revision/base/version fields (96-146). | `tests/integration/sprint2-fixes.test.ts:588-630` `"FIX-001 #1: createDraft retries when scheduling data changes during AI planning"` asserts draft revision matches current revision and includes task added during planning. Full suite PASS includes this test. | PASS | Low: after 3 retries throws `STALE_DRAFT` conflict (645) — caller/user must retry; acceptable but user-visible under heavy contention. |
| 2 | Confirm hard constraints / ACK | `src/modules/planner/service.ts:799-824` confirm checks draft status/base/revision stale, requires `acknowledgedWarnings===true` when engine warnings/conflicts exist (`ACKNOWLEDGEMENT_REQUIRED`), revalidates with `validateBlocks` and rejects `DRAFT_CONSTRAINT_VIOLATION`; stale path marks draft STALE (924-935). | `tests/integration/sprint2-fixes.test.ts:183-242` `"FIX-2: confirm requires acknowledgement and revalidates hard constraints"` asserts 409 `ACKNOWLEDGEMENT_REQUIRED`, then accepts with ack, stores `acknowledgedWarnings`; archived-task rollback draft confirm rejected with 409 `DRAFT_CONSTRAINT_VIOLATION` and active unchanged. | PASS | Low: warning/ack payload is stored as JSON; no schema-level enum for warning kinds. |
| 3 | Idempotency | `src/modules/planner/service.ts:374-424` `idempotencyFingerprint` SHA-256 binds operation+target+payload; `findIdempotentReplay` scopes by owner+key and compares stored fingerprint on ActivityLog afterData (`IDEMPOTENCY_CONFLICT` on mismatch). Used in confirm (764-773, 916-921) and restore (993-1004, 1155-1167) with P2002 race fallback. | `tests/integration/sprint2-fixes.test.ts:245-307` `"FIX-3..."` same key replay returns same version; different payload/target with same key => 409 `IDEMPOTENCY_CONFLICT`; restore replay/idempotency also verified. `632-686` `"FIX-001 #3 evidence..."` proves owner scoping and fingerprint binding. | PASS | Medium: idempotency fingerprint stored in ActivityLog afterData (no dedicated column/index) — relies on log lookup by owner/entity/action; acceptable for MVP but less explicit than dedicated idempotency table. |
| 4 | Rate limit / trusted proxy | `src/shared/rate-limit.ts:58-82` reads last `X-Forwarded-For` only when `TRUST_PROXY==="true"`, validates with `isIP`, never uses `X-Real-IP`; no trusted IP => account-based key; production missing IP+account => 500 `RATE_LIMIT_CONFIG`; non-prod local fallback. `docs/DEPLOYMENT.md:3-33` and `README.md:169` document contract. Routes: `src/app/api/auth/login/route.ts:17`, `src/app/api/auth/forgot-password/route.ts:21`. | `tests/validation/rate-limit.test.ts:1-177` covers A-F (last XFF only, missing/invalid/spoof ignored, TRUST_PROXY off ignores headers, production fail-closed, per-account isolation, 11th login/6th forgot 429, spoof bypass blocked, sweep, cap). `tests/integration/sprint2.test.ts:489-525` real route test for 429 and forgot-password non-enumeration. | PASS | Medium: in-memory per-process limiter (documented shortcut in code/docs) — not shared across instances/restarts; production multi-instance would weaken limits. |
| 5 | Recurrence exception / buffer | `src/modules/calendar/recurrence.ts:59-157` keeps cancelled/archived exceptions in map so original occurrence suppressed; moved exception emitted by actual time/window; archived exception restores original. `src/modules/planner/service.ts:1170-1199` `hasBufferedConflict` expands range by max buffer (`event.bufferOverrideMinutes ?? profile.defaultBufferMinutes ?? 15`), checks buffered overlap. `1207-1258` conflict draft serialized/deduped (`EVENT_CONFLICT`, basedOnVersionId). `src/modules/calendar/service.ts` passes bufferOverride through create/update and triggers conflict hook. | `tests/scheduling-engine/qa-fixes.test.ts:125-194` cases A-E (moved replaces original; cancelled hides; archived restores original; moved-out suppresses original; other occurrences unaffected). `tests/integration/sprint2-fixes.test.ts:309-414` `"FIX-5..."` recurring/moved-in/moved-out exception conflict behavior. `688-801` `"FIX-001 #5..."` buffer default/override/zero/concurrent dedupe. | PASS | Low: conflict hook catches/logs errors (`service.ts:1256-1258`) so calendar mutation still succeeds but conflict draft may be missing on unexpected runtime error (availability over consistency by design). |
| 6 | Revision / activeVersionId | `src/modules/profile/service.ts` bumps `planningStateRevision` on planning-relevant profile changes (tx-safe helpers used by services). `src/modules/planner/service.ts:944-980` `listVersions` returns `activeVersionId` and `profileRevision` from profile. Restore checks expected base version + revision under lock (1005-1024). Confirm checks revision/base version (786-797). | `tests/integration/sprint2-fixes.test.ts:416-448` `"FIX-6..."` stale restore rejected after timezone/revision/base mismatch. `803-874` `"FIX-001 #6 sync..."` listVersions revision/activeVersionId stay in sync through draft/confirm/archive/restore/mutations. | PASS | Low: revision is integer counter; correctness depends on all planning-relevant mutations bumping revision (covered by current services/tests, but future code paths must keep using same helper). |
| 7 | PATCH / past blocks / no-op | `src/modules/planner/service.ts:706-742` computes `changedEdits`; validates with `requireFuture: true` and `requireFutureForIds` only for changed edits; unchanged past blocks are not treated as moved edits. Confirm revalidates full draft (`812-824`) without future-only edit filter (intentional). | `tests/integration/sprint2-fixes.test.ts:450-496` `"FIX-7..."` changed future edit accepted while unchanged old past block remains; real move of past block rejected `DRAFT_CONSTRAINT_VIOLATION`; confirm accepts unchanged old block. `498-544` `"FIX-7b: PATCH accepts no-op past edits, rejects real past moves, and still updates changed blocks"` asserts no-op keeps origin/`isManuallyEdited=false`, rejects real past move, mixed no-op+changed updates only changed block. Regression run this session: PASS. | PASS | Low: full-draft confirm still rejects drafts whose blocks violate hard constraints; this is intended but can surprise users with old drafts. |
| 8 | Notification error handling | `src/components/workspace.tsx:469-507` `loadNotifications` handles non-ok + catch and sets error; `markNotificationRead` optimistic update then rollback on non-ok/catch and sets error. `src/components/planner-panel.tsx:516-523, 608-649` renders error + "Thử lại" for history/notifications; empty state hidden when error. API routes return JSON errors (`src/app/api/notifications/route.ts`, `[id]/route.ts`). | `tests/e2e/planner.spec.ts:415-502` `"Notifications: load error has retry, mark-read failure rolls back"` mocks 500 load then retry success; mocks 500 mark-read then rollback keeps unread button, then success removes button. `test-results/.last-run.json` status passed (existing evidence; not rerun this session). | PASS WITH NOTES | Medium: E2E not rerun in this session; evidence is prior run artifact (`test-results/.last-run.json`) only. UI catch blocks are broad but user-safe (show message + rollback). |
| 9 | E2E conflict collector | `tests/e2e/planner.spec.ts:15-46` `createResponseCollector` records `{method, pathname, search, status, step, testName}` for 409/5xx API responses. `96-110,311-365` wires collector and asserts only 2 exact expected 409 tuples (invalid sleep edit, stale confirm) and zero 5xx; checks console errors against expected 409s. `367-413` self-test proves collector records unexpected 409/5xx. | Same file: `"Conflict collector records unexpected 409/5xx..."` (367-413) and main flow assertions (311-354). Prior E2E artifact `test-results/.last-run.json` passed. | PASS WITH NOTES | Medium: not rerun this session. Collector is in-test (not production telemetry). |

## C. Runtime Verification

| Check | Result | Evidence |
|---|---|---|
| `prisma migrate status` | PASS (up to date) | Command: `npx.cmd prisma migrate status`; exit 0. Output: `2 migrations found in prisma/migrations` / `Database schema is up to date!` |
| `npm test` | PASS | Command: `npm.cmd test`; exit 0. Output summary: `Test Files 11 passed (11)`, `Tests 95 passed (95)`, duration 2.71s. Note: includes expected Prisma unique-constraint error log line in stdout from `tests/integration/core.test.ts` TC-12/TC-21 case but test passed. |
| Targeted regression | PASS | `node node_modules/vitest/vitest.mjs run tests/scheduling-engine/qa-fixes.test.ts` => `1 passed (1)`, `8 passed (8)`. |
| `npx tsc --noEmit` | PASS | Exit code `TSC_EXIT=0`. |
| `npm run build` | PASS | Exit code `BUILD_EXIT=0`. Next.js 15.5.31 production build compiled successfully; routes/pages generated. |
| `npm run test:e2e` | NOT RERUN THIS SESSION | Existing artifact only: `test-results/.last-run.json` = `{"status":"passed","failedTests":[]}` (read during this session). No new Playwright raw output captured now. |

### Phase B — recurrence A-E detail (qa-fixes.test.ts)
- File: `tests/scheduling-engine/qa-fixes.test.ts`
- A (153-160): `"A: moved exception replaces the original occurrence"` — asserts only moved source emitted and moved start time.
- B (162-164): `"B: cancelled exception hides the original occurrence and emits nothing"` — asserts empty result.
- C (166-172): `"C: ARCHIVED exception restores the original occurrence and is not emitted"` — asserts parent occurrence restored, `isException=false`.
- D (174-180): `"D: moved exception outside the recurrence window suppresses the original"` — asserts empty result.
- E (182-193): `"E: other weekly occurrences are unaffected"` — asserts week-1 parent + moved week-2 exception only.
- Raw output (this session):
```
 RUN  v2.1.9 D:/Dự án cá nhân/EduMind
 ✓ tests/scheduling-engine/qa-fixes.test.ts (8 tests) 8ms
 Test Files  1 passed (1)
      Tests  8 passed (8)
   Start at  16:12:54
   Duration  316ms (transform 44ms, setup 0ms, collect 64ms, tests 8ms, environment 0ms, prepare 73ms)
```

### FIX-7b verification (requested)
- Test exists: `tests/integration/sprint2-fixes.test.ts:498` `"FIX-7b: PATCH accepts no-op past edits, rejects real past moves, and still updates changed blocks"`.
- Assertions (514-543): no-op past edit keeps old start and `origin==="ENGINE"`, `isManuallyEdited===false`; real past move rejects `DRAFT_CONSTRAINT_VIOLATION`; mixed no-op + changed edit keeps old unchanged and updates moved block as `USER_MANUAL`/`isManuallyEdited===true`.
- Execution evidence: included in full `npm test` run this session — `tests/integration/sprint2-fixes.test.ts (13 tests)` PASS.

## D. Database Cleanup

Scope rule followed: deleted only exact E2E accounts from the latest Runtime Verification run (the 4 accounts matching latest run timestamps/IDs). No wildcard delete. No non-E2E data deleted.

### E2E source identity check
- `tests/e2e/planner.spec.ts:84,418` creates accounts as `quang-${project}-${unique}@test.edumind.local` and `notif-${project}-${unique}@test.edumind.local`.

### Accounts found (pattern-matching, for transparency)
- Total users in DB: 16.
- Matching E2E-pattern users: 14.
- Latest Runtime Verification run (deleted): 4 accounts
  - `quang-desktop-1798102787663-faosp@test.edumind.local` | 2026-12-24T08:59:48.230Z | cfcf2633-9e98-4200-817a-74ecd63301aa
  - `notif-desktop-1798102795975-9rx5d@test.edumind.local` | 2026-12-24T08:59:56.483Z | 52f91fbd-441d-4f13-96db-e90f3356da85
  - `quang-mobile-1798102806517-xck05@test.edumind.local` | 2026-12-24T09:00:07.054Z | ee2de5ec-ed7e-4605-89fb-5c68440bccbb
  - `notif-mobile-1798102815148-zkaqx@test.edumind.local` | 2026-12-24T09:00:15.640Z | 67f2badf-8129-4a78-ac60-8fe981a680d8
- Older E2E-pattern accounts (NOT deleted, not proven to be latest run): 10 accounts (timestamps 2026-12-24T03:45:58Z to 03:51:30Z).

### Pre-delete counts (exact 4 IDs)
`{"user":4,"userProfile":4,"task":8,"calendarEvent":4,"scheduleVersion":16,"scheduleBlock":44,"notification":4,"activityLog":8,"refreshSession":8,"passwordResetToken":0}`

### Delete action
- Method: Prisma transaction, `deleteMany` by exact 4 user IDs only.
- Result: `DELETED_USERS=4`.

### Post-delete verification
`{"user":0,"userProfile":0,"task":0,"calendarEvent":0,"scheduleVersion":0,"scheduleBlock":0,"notification":0,"activityLog":0,"refreshSession":0,"passwordResetToken":0}` (for those exact IDs)

### Data not deleted / undetermined
- 10 older E2E-pattern accounts remain because they are not proven to belong to the latest Runtime Verification run. Left untouched per instruction.

## E. Security Verification
- `TRUST_PROXY` docs: `README.md:169` documents "only set true behind one reverse proxy that appends peer IP to end of X-Forwarded-For"; `docs/DEPLOYMENT.md:3-33` documents contract, no direct app exposure, only last XFF element, `isIP` validation, no X-Real-IP, production fail-closed/no shared unknown bucket.
- Trusted proxy code: `src/shared/rate-limit.ts:58-66` returns null unless `TRUST_PROXY==="true"`; uses last XFF element only; validates with `isIP`.
- `X-Real-IP`: `rg -n -- "x-real-ip|X-Real-IP" src` => no matches (`XREALIP_EXIT=1`, PowerShell exit code for no-match). Docs explicitly state not used.
- Production missing IP/account: `clientRateKey` throws 500 `RATE_LIMIT_CONFIG` (`rate-limit.ts:78-80`), covered by test.
- `dangerouslySetInnerHTML`: `rg -n -- "dangerouslySetInnerHTML" src` => no matches (`DANGER_EXIT=1`). Also asserted by integration test `tests/integration/sprint2.test.ts:146-157`.
- Secret handling: no `.env` content read/printed. No secret values inserted into report. `.env` is untracked/ignored by git status? (`.gitignore` exists); file exists locally but was not read.

## F. Git Integrity

### Commands run
- `git status --short`
- `git diff --stat`
- `git diff --check` (exit 0)

### Baseline comparison
- Branch/head before worktree changes context: latest commits are `51300c6 fix: complete Sprint 1 core and QA regressions`, `27e4183`, `51134fb...` (from `git log --oneline -5`).
- Working tree is **not clean**; many Sprint 2 implementation/test/doc files are modified/untracked and uncommitted.

### Modified tracked files (Sprint 2-related / review-needed)
- `.env.example`, `README.md`, `package-lock.json`, `package.json`, `prisma/schema.prisma`
- `src/app/api/auth/forgot-password/route.ts`, `src/app/api/auth/login/route.ts`
- `src/app/globals.css`, `src/components/workspace.tsx`
- `src/modules/calendar/recurrence.ts`, `src/modules/calendar/service.ts`
- `src/modules/planner/ports.ts`, `src/modules/profile/service.ts`, `src/modules/tasks/service.ts`
- `tests/scheduling-engine/qa-fixes.test.ts`

### Untracked files
- Sprint 2 code/docs/tests: `docs/DEPLOYMENT.md`, `playwright.config.ts`, `prisma/migrations/20261224033745_sprint2_notification_group_count/`, `src/app/api/notifications/`, `src/app/api/planner/`, `src/components/planner-panel.tsx`, `src/modules/notifications/`, `src/modules/planner/explanation.ts`, `src/modules/planner/service.ts`, `src/modules/planner/validation.ts`, `src/shared/rate-limit.ts`, `tests/e2e/`, `tests/integration/sprint2-fixes.test.ts`, `tests/integration/sprint2.test.ts`, `tests/validation/rate-limit.test.ts`
- Runtime/test artifact: `test-results/` (contains `.last-run.json` only; not deleted)

### Deleted files
- None shown by git status/diff stat.

### Notes
- `git diff --check` exit 0 (no whitespace/conflict-marker errors). LF/CRLF warnings appeared in PowerShell output for touched files.
- No file deleted/restored/committed/stashed by this closure pass.

## G. Remaining Risks

| Severity | Risk | Why it remains |
|---|---|---|
| High | E2E not rerun in this closure session | Only prior artifact (`test-results/.last-run.json` passed) was verified; no fresh Playwright run/raw log in this session. Any environment drift would be undetected. |
| Medium | 10 old E2E-pattern test accounts still exist in DB | Older runs (03:45-03:51Z) were not proven to be the latest Runtime Verification run; deletion was intentionally blocked by scope rule. |
| Medium | Rate limiter is in-memory per process | Documented shortcut (`src/shared/rate-limit.ts:25-29`, `docs/DEPLOYMENT.md:25-33`); unsafe for multi-instance/serverless until shared store is used. |
| Medium | Idempotency fingerprint stored in ActivityLog afterData | Works with current lookup but not a dedicated idempotency record; future refactors could break replay semantics if log shape changes. |
| Medium | Large uncommitted Sprint 2 working tree | All Sprint 2 code/tests appear local/uncommitted; release/audit reproducibility depends on committing the right set after QA approval. |
| Low | Conflict-draft hook swallows runtime errors | `maybeCreateConflictDraft` catches and logs warning (`service.ts:1256-1258`); calendar mutation succeeds but user may miss conflict draft on rare failure. |
| Low | Draft creation retries then fails after 3 attempts | `createDraftInternal` throws `STALE_DRAFT` after 3 revision-race retries (645); safe but noisy under contention. |
| Low | `npm test` output includes expected Prisma unique-constraint error log | Test passes, but noisy log may confuse operators. |

## H. Developer Recommendation

**READY FOR FINAL QA REVIEW**

Reason: the 9 listed findings have current source+test evidence, regression/TS/build/migration checks passed with raw output, and latest-run E2E test data was cleaned with post-verification. This is **not** a Gate PASS declaration. Final QA should review the E2E-not-rerun note and remaining old test accounts before any PASS decision.
