import 'dotenv/config'; // Đọc .env (GEMINI_API_KEY, GEMINI_MODEL) khi chạy từ thư mục prototype
import { GoogleGenAI } from '@google/genai';
import { TaskAnalysisSchema, type TaskAnalysis } from './schema.js';
import { RETRY_NOTE, SYSTEM_PROMPT, buildUserPrompt, type TaskInput } from './prompt.js';

const TIMEOUT_MS = 10_000; // NFR-REL-01: quá 10s coi như thất bại để chuyển fallback
const MAX_ATTEMPTS = 2; // 1 lần gọi + 1 lần retry
const MODEL = process.env.GEMINI_MODEL ?? 'gemini-2.5-flash';

export type AnalyzerErrorType =
  | 'TIMEOUT'
  | 'EMPTY_RESPONSE'
  | 'INVALID_JSON'
  | 'SCHEMA_MISMATCH'
  | 'PROVIDER_ERROR';

/** Log tối thiểu để đánh giá prototype (tương ứng các cột của ai_interaction_logs sau này). */
export interface AnalyzerLog {
  status: 'VALIDATED' | 'FAILED';
  attempts: number;
  latencyMs: number;
  model: string;
}

export type AnalyzerOutcome =
  | { ok: true; data: TaskAnalysis; log: AnalyzerLog }
  | {
      ok: false;
      errorType: AnalyzerErrorType;
      errorMessage: string;
      /** Đầu ra thô của LLM (nếu có) để debug/đo lường, không hiển thị trực tiếp cho user. */
      rawOutput?: string;
      log: AnalyzerLog;
    };

type ParseResult =
  | { ok: true; data: TaskAnalysis }
  | { ok: false; errorType: 'EMPTY_RESPONSE' | 'INVALID_JSON' | 'SCHEMA_MISMATCH'; errorMessage: string; rawOutput?: string };

/**
 * Tầng phòng thủ 1: LLM là nguồn dữ liệu không đáng tin.
 * Làm sạch markdown, parse JSON, rồi bắt buộc validate bằng Zod.
 */
export function parseModelOutput(raw: string): ParseResult {
  // Gemini đôi khi vẫn bọc ```json ... ``` dù prompt cấm.
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  if (!cleaned) {
    return { ok: false, errorType: 'EMPTY_RESPONSE', errorMessage: 'AI trả về nội dung rỗng.' };
  }

  let json: unknown;
  try {
    json = JSON.parse(cleaned);
  } catch {
    return {
      ok: false,
      errorType: 'INVALID_JSON',
      errorMessage: 'AI trả về dữ liệu không phải JSON hợp lệ.',
      rawOutput: raw,
    };
  }

  const parsed = TaskAnalysisSchema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      errorType: 'SCHEMA_MISMATCH',
      errorMessage: `AI trả về sai cấu trúc nhiệm vụ: ${parsed.error.issues
        .slice(0, 3)
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join(' | ')}`,
      rawOutput: raw,
    };
  }

  return { ok: true, data: parsed.data };
}

function isTimeout(error: unknown): boolean {
  const name = typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : '';
  const message = error instanceof Error ? error.message : String(error);
  return name === 'TimeoutError' || name === 'AbortError' || /timeout|abort/i.test(message);
}

/**
 * Phân tích mô tả bài tập thành các bước + thời lượng.
 * Không bao giờ throw: mọi lỗi trả về AnalyzerOutcome để UI chuyển sang nhập tay (NFR-REL-01).
 */
export async function analyzeTask(input: TaskInput): Promise<AnalyzerOutcome> {
  const startedAt = performance.now();
  const elapsed = () => Math.round(performance.now() - startedAt);
  const fail = (
    errorType: AnalyzerErrorType,
    errorMessage: string,
    attempts: number,
    rawOutput?: string,
  ): AnalyzerOutcome => ({
    ok: false,
    errorType,
    errorMessage,
    ...(rawOutput !== undefined ? { rawOutput } : {}),
    log: { status: 'FAILED', attempts, latencyMs: elapsed(), model: MODEL },
  });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return fail('PROVIDER_ERROR', 'Chưa cấu hình GEMINI_API_KEY trong file .env.', 0);
  }

  const ai = new GoogleGenAI({ apiKey });
  const basePrompt = buildUserPrompt(input);
  let lastError: { errorType: AnalyzerErrorType; errorMessage: string; rawOutput?: string } | undefined;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    // Chỉ nhắc lại format khi lần trước lỗi định dạng; lỗi mạng thì gửi lại nguyên prompt.
    const needsFormatHint =
      lastError?.errorType === 'EMPTY_RESPONSE' ||
      lastError?.errorType === 'INVALID_JSON' ||
      lastError?.errorType === 'SCHEMA_MISMATCH';
    const contents = needsFormatHint ? basePrompt + RETRY_NOTE : basePrompt;

    let raw: string;
    try {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents,
        config: {
          systemInstruction: SYSTEM_PROMPT,
          temperature: 0.4,
          responseMimeType: 'application/json',
          abortSignal: AbortSignal.timeout(TIMEOUT_MS), // hard timeout cho từng lần gọi
        },
      });
      raw = response.text ?? '';
    } catch (error) {
      const timeout = isTimeout(error);
      lastError = {
        errorType: timeout ? 'TIMEOUT' : 'PROVIDER_ERROR',
        errorMessage: timeout
          ? `AI phân tích quá ${TIMEOUT_MS / 1000} giây.`
          : `Không gọi được dịch vụ AI: ${error instanceof Error ? error.message : String(error)}`,
      };
      // Timeout không retry: chờ thêm 10s nữa chỉ làm chậm fallback.
      if (timeout) return fail(lastError.errorType, lastError.errorMessage, attempt);
      continue;
    }

    const parsed = parseModelOutput(raw);
    if (parsed.ok) {
      return {
        ok: true,
        data: parsed.data,
        log: { status: 'VALIDATED', attempts: attempt, latencyMs: elapsed(), model: MODEL },
      };
    }

    lastError = parsed;
  }

  // Đã retry hết lượt mà vẫn lỗi → trả object có cấu trúc, không throw.
  return fail(
    lastError?.errorType ?? 'PROVIDER_ERROR',
    lastError?.errorMessage ?? 'Không phân tích được nhiệm vụ.',
    MAX_ATTEMPTS,
    lastError?.rawOutput,
  );
}
