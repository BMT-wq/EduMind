import { z } from "zod";
import { AppError } from "./errors";

/**
 * Strict positive integer parser. Rejects decimals ("1.5"), trailing junk
 * ("12abc"), empty strings and non-finite numbers — no parseInt coercion.
 */
export function parseStrictInt(raw: unknown, field = "value"): number {
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || !Number.isFinite(raw)) {
      throw new Error(`${field} phải là số nguyên.`);
    }
    return raw;
  }
  if (typeof raw === "string" && /^\d+$/.test(raw.trim())) {
    const value = Number(raw.trim());
    if (Number.isSafeInteger(value)) return value;
  }
  throw new Error(`${field} phải là số nguyên.`);
}

/** zod schema that applies the strict integer rules before range checks. */
export const strictIntSchema = z.preprocess((value) => {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "" || !/^\d+$/.test(trimmed)) return value;
    return Number(trimmed);
  }
  return value;
}, z.number().int().finite());

export const estimatedMinutesSchema = strictIntSchema.pipe(
  z
    .number()
    .int()
    .min(1, "Thời lượng phải từ 1 đến 2400 phút.")
    .max(2400, "Quá 2400 phút. Hãy chia nhỏ thành nhiều nhiệm vụ con."),
);

export const hhmmSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Giờ phải theo định dạng HH:mm.");

/** Only blocks deadlines in the past or exactly now (TC-05). */
export function isDeadlineInFuture(deadline: Date, now: Date = new Date()): boolean {
  return deadline.getTime() > now.getTime();
}

export const isoDateTimeSchema = z
  .string()
  .datetime({ offset: true })
  .or(z.string().datetime())
  .transform((value) => new Date(value));

/** Parses input with a zod schema, throwing a 422 AppError with the first message. */
export function parseWith<S extends z.ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new AppError(422, "VALIDATION_ERROR", issue?.message ?? "Dữ liệu không hợp lệ.");
  }
  return result.data;
}
