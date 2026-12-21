import { z } from "zod";
import { estimatedMinutesSchema, isoDateTimeSchema } from "@/shared/validation";

const taskFields = {
  title: z.string().trim().min(1, "Tên nhiệm vụ chưa được điền.").max(200),
  subject: z.string().trim().max(100).nullable().optional(),
  deadlineAt: isoDateTimeSchema,
  estimatedMinutes: estimatedMinutesSchema,
  priority: z.enum(["LOW", "MEDIUM", "HIGH"]).default("MEDIUM"),
};

export const createTaskSchema = z.object(taskFields);

export const updateTaskSchema = z
  .object({
    title: taskFields.title.optional(),
    subject: taskFields.subject,
    deadlineAt: taskFields.deadlineAt.optional(),
    estimatedMinutes: taskFields.estimatedMinutes.optional(),
    priority: z.enum(["LOW", "MEDIUM", "HIGH"]).optional(),
    status: z.enum(["TODO", "IN_PROGRESS", "DONE", "ARCHIVED"]).optional(),
    actualMinutes: z.number().int().min(0).max(2400).nullable().optional(),
  })
  .strict();

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
