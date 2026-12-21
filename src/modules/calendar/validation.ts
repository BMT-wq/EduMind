import { z } from "zod";
import { hhmmSchema, isoDateTimeSchema } from "@/shared/validation";
import { isValidRecurrenceRule } from "./recurrence";

export const EVENT_TYPES = [
  "CLASS",
  "WORK",
  "PERSONAL_FIXED",
  "SLEEP",
  "MEAL",
  "OTHER_LOCKED",
] as const;

const dateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày phải theo định dạng YYYY-MM-DD.");

const commonFields = {
  title: z.string().trim().min(1, "Tiêu đề chưa được điền.").max(200),
  type: z.enum(EVENT_TYPES),
  isLocked: z.boolean().default(false),
  bufferOverrideMinutes: z.number().int().min(0).max(240).nullable().optional(),
  recurrenceRule: z
    .string()
    .refine(isValidRecurrenceRule, "Quy tắc lặp phải có dạng WEEKLY:MO,TU,...")
    .nullable()
    .optional(),
  // Full datetime form (used when both provided; endAt <= startAt is rejected).
  startAt: isoDateTimeSchema.optional(),
  endAt: isoDateTimeSchema.optional(),
  // Time-only form (overnight: endTime < startTime => +1 day automatically).
  date: dateOnlySchema.optional(),
  startTime: hhmmSchema.optional(),
  endTime: hhmmSchema.optional(),
};

function hasFull(e: { startAt?: Date; endAt?: Date }) {
  return e.startAt instanceof Date || e.endAt instanceof Date;
}

function refineTimeShape(
  value: {
    startAt?: Date;
    endAt?: Date;
    date?: string;
    startTime?: string;
    endTime?: string;
  },
  ctx: z.RefinementCtx,
) {
  const full = hasFull(value);
  const timed = Boolean(value.date || value.startTime || value.endTime);
  if (full && (value.endAt === undefined || value.startAt === undefined)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Cần nhập đủ bắt đầu và kết thúc.", path: ["endAt"] });
    return;
  }
  if (full && value.endAt!.getTime() <= value.startAt!.getTime()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Thời gian kết thúc phải sau thời gian bắt đầu.",
      path: ["endAt"],
    });
    return;
  }
  if (!full) {
    if (!value.date || !value.startTime || !value.endTime) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Cần nhập ngày, giờ bắt đầu và giờ kết thúc.",
        path: ["startTime"],
      });
      return;
    }
    if (value.startTime === value.endTime) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Giờ bắt đầu và kết thúc không được trùng nhau.",
        path: ["endTime"],
      });
    }
  }
  if (full && timed) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Chỉ dùng một trong hai dạng: datetime đầy đủ hoặc ngày + giờ.",
      path: ["startAt"],
    });
  }
}

export const createCalendarEventSchema = z.object(commonFields).superRefine(refineTimeShape);

export const updateCalendarEventSchema = z
  .object({
    ...commonFields,
    title: commonFields.title.optional(),
    type: commonFields.type.optional(),
    isLocked: z.boolean().optional(),
    scope: z.enum(["ALL", "THIS"]).default("ALL"),
    occurrenceStartAt: isoDateTimeSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const touchesTime =
      value.startAt !== undefined ||
      value.endAt !== undefined ||
      value.date !== undefined ||
      value.startTime !== undefined ||
      value.endTime !== undefined;
    if (touchesTime) refineTimeShape(value, ctx);
    if (value.scope === "THIS" && !value.occurrenceStartAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Thiếu thời điểm buổi lặp cần sửa.",
        path: ["occurrenceStartAt"],
      });
    }
  });

export type CreateCalendarEventInput = z.infer<typeof createCalendarEventSchema>;
export type UpdateCalendarEventInput = z.infer<typeof updateCalendarEventSchema>;
