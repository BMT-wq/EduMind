import { GoogleGenAI } from '@google/genai';
import { TaskAnalysisSchema, type TaskAnalysis } from './schema.js';
import {
  RETRY_NOTE,
  SYSTEM_PROMPT,
  formatUserPrompt,
  type AnalyzeInput,
} from './prompt.js';

const TIMEOUT_MS = 10_000;
const MAX_ATTEMPTS = 2; // 1 lần gọi + 1 lần retry khi sai format
const MODEL = process.env.GEMINI_MODEL ?? 'gemini-2.5-flash';

export type AnalysisErrorCode =
  | 'MISSING_API_KEY'
  | 'TIMEOUT'
  | 'API_ERROR'
  | 'INVALID_FORMAT';

export interface AnalysisError {
  code: AnalysisErrorCode;
  /** Thông điệp an toàn để hiển thị cho sinh viên. */
  message: string;
  /** Chi tiết kỹ thuật cho log. */
  details?: string;
}

export type AnalyzeResult =
  | { ok: true; data: TaskAnalysis; attempts: number }
  | { ok: false; error: AnalysisError; attempts: number };

async function callModel(ai: GoogleGenAI, userPrompt: string): Promise<string> {
  const response = await ai.models.generateContent({
    model: MODEL,
    contents: userPrompt,
    config: {
      systemInstruction: SYSTEM_PROMPT,
      temperature: 0.4,
      responseMimeType: 'application/json',
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    },
  });
  return response.text ?? '';
}

function parseAnalysis(raw: string): { ok: true; data: TaskAnalysis } | { ok: false; error: AnalysisError } {
  // Gemini đôi khi vẫn bọc JSON trong markdown dù đã yêu cầu json thuần.
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');

  let json: unknown;
  try {
    json = JSON.parse(cleaned);
  } catch {
    return {
      ok: false,
      error: { code: 'INVALID_FORMAT', message: 'AI trả về dữ liệu không phải JSON.' },
    };
  }

  const result = TaskAnalysisSchema.safeParse(json);
  if (!result.success) {
    return {
      ok: false,
      error: {
        code: 'INVALID_FORMAT',
        message: 'AI trả về sai cấu trúc nhiệm vụ.',
        details: result.error.issues
          .slice(0, 3)
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
          .join(' | '),
      },
    };
  }
  return { ok: true, data: result.data };
}

function classifyException(error: unknown): AnalysisError {
  const name = typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : '';
  const message = error instanceof Error ? error.message : String(error);

  if (name === 'TimeoutError' || name === 'AbortError' || /timeout|abort/i.test(message)) {
    return {
      code: 'TIMEOUT',
      message: `AI phân tích quá ${TIMEOUT_MS / 1000} giây.`,
      details: message,
    };
  }
  return {
    code: 'API_ERROR',
    message: 'Không gọi được dịch vụ AI.',
    details: message,
  };
}

/**
 * Phân tích mô tả bài tập thành các bước + thời lượng.
 * Không bao giờ throw: mọi lỗi trả về dạng có cấu trúc để UI chuyển sang nhập tay (NFR-REL-01).
 */
export async function analyzeTask(input: AnalyzeInput): Promise<AnalyzeResult> {
  const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    return {
      ok: false,
      attempts: 0,
      error: {
        code: 'MISSING_API_KEY',
        message: 'Chưa cấu hình API key cho AI Task Analyzer.',
      },
    };
  }

  const ai = new GoogleGenAI({ apiKey });
  const userPrompt = formatUserPrompt(input);
  let lastFormatError: AnalysisError | undefined;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const prompt = attempt === 1 ? userPrompt : userPrompt + RETRY_NOTE;

    let raw: string;
    try {
      raw = await callModel(ai, prompt);
    } catch (error) {
      // Lỗi mạng/timeout: retry chỉ làm chậm fallback, nên trả lỗi ngay.
      return { ok: false, error: classifyException(error), attempts: attempt };
    }

    const parsed = parseAnalysis(raw);
    if (parsed.ok) {
      return { ok: true, data: parsed.data, attempts: attempt };
    }
    lastFormatError = parsed.error;
  }

  return {
    ok: false,
    error: lastFormatError ?? {
      code: 'INVALID_FORMAT',
      message: 'AI trả về sai cấu trúc nhiệm vụ.',
    },
    attempts: MAX_ATTEMPTS,
  };
}
