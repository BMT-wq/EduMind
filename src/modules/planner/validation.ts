import { z } from "zod";

const isoDate = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value));

export const patchDraftSchema = z
  .object({
    draftId: z.string().uuid("Bản nháp không hợp lệ."),
    edits: z
      .array(
        z
          .object({
            blockId: z.string().uuid(),
            startAt: isoDate,
            endAt: isoDate,
          })
          .strict(),
      )
      .min(1, "Chưa có khối nào được chỉnh.")
      .max(200),
  })
  .strict();

export const confirmDraftSchema = z
  .object({
    draftId: z.string().uuid("Bản nháp không hợp lệ."),
    expectedBaseVersionId: z.string().uuid().nullable(),
    expectedPlanningRevision: z.number().int().min(0),
    idempotencyKey: z.string().trim().min(8, "Thiếu khóa chống trùng.").max(128),
    acknowledgedWarnings: z.boolean().optional(),
  })
  .strict();

export const restoreVersionSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8, "Thiếu khóa chống trùng.").max(128),
    expectedBaseVersionId: z.string().uuid().nullable(),
    expectedPlanningRevision: z.number().int().min(0),
  })
  .strict();

export const createDraftSchema = z.object({}).strict().optional();

export type PatchDraftInput = z.infer<typeof patchDraftSchema>;
export type ConfirmDraftInput = z.infer<typeof confirmDraftSchema>;
export type RestoreVersionInput = z.infer<typeof restoreVersionSchema>;
