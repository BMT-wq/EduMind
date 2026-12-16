import { z } from 'zod';

/** Giới hạn thời lượng 1 bước: 15 phút (việc nhỏ nhất còn ý nghĩa) → 240 phút (4h, chặn ước lượng phi thực tế). */
export const MIN_STEP_MINUTES = 15;
export const MAX_STEP_MINUTES = 240;

export const TaskStepSchema = z.object({
  orderIndex: z.number().int().min(1).max(8),
  title: z.string().trim().min(1).max(160),
  estimatedMinutes: z.number().int().min(MIN_STEP_MINUTES).max(MAX_STEP_MINUTES),
});

/**
 * Hợp đồng đầu ra duy nhất giữa LLM và hệ thống.
 * Không có bất kỳ trường ngày/giờ nào — việc xếp lịch thuộc module khác (BR-01).
 */
export const TaskAnalysisSchema = z
  .object({
    taskTitle: z.string().trim().min(3).max(120),
    steps: z.array(TaskStepSchema).min(2).max(8),
    /** Những điểm mô tả còn thiếu/mơ hồ, để UI hỏi lại sinh viên. */
    ambiguities: z.array(z.string().trim().min(1).max(300)).max(10),
    confidence: z.number().min(0).max(1),
  })
  .refine(
    (a) => a.steps.every((step, i) => step.orderIndex === i + 1),
    { message: 'orderIndex phải liên tục và bắt đầu từ 1', path: ['steps'] },
  );

export type TaskStep = z.infer<typeof TaskStepSchema>;
export type TaskAnalysis = z.infer<typeof TaskAnalysisSchema>;
