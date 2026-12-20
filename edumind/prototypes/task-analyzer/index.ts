import { analyzeTask } from './analyzer.js';
import type { TaskInput } from './prompt.js';

/** 3 test case thực tế: rõ ràng / mơ hồ / thiếu thông tin. */
const TEST_CASES: { label: string; input: TaskInput }[] = [
  {
    label: 'Case 1 — RÕ RÀNG',
    input: {
      description: 'Ôn tập 4 chương môn Cấu trúc dữ liệu cho bài kiểm tra giữa kỳ sau 5 ngày nữa',
      subject: 'Cấu trúc dữ liệu',
    },
  },
  {
    label: 'Case 2 — MƠ HỒ',
    input: {
      description: 'Làm đồ án môn Cơ sở dữ liệu tuần sau nộp',
      subject: 'Cơ sở dữ liệu',
    },
  },
  {
    label: 'Case 3 — THIẾU THÔNG TIN',
    input: {
      description: 'Học tiếng Anh',
    },
  },
];

async function main(): Promise<void> {
  // Chạy tuần tự để dễ đọc kết quả và tránh dồn rate limit.
  for (const testCase of TEST_CASES) {
    console.log(`\n================ ${testCase.label} ================`);
    console.log(`Mô tả: ${testCase.input.description}`);

    const outcome = await analyzeTask(testCase.input);
    const { log } = outcome;

    console.log(
      `LOG: status=${log.status} | attempts=${log.attempts} | latency=${log.latencyMs}ms | model=${log.model}`,
    );

    if (outcome.ok) {
      console.log(JSON.stringify(outcome.data, null, 2));
    } else {
      console.log(`errorType: ${outcome.errorType}`);
      console.log(`errorMessage: ${outcome.errorMessage}`);
      if (outcome.rawOutput) console.log(`rawOutput: ${outcome.rawOutput}`);
      console.log('→ Kích hoạt fallback nhập tay (NFR-REL-01).');
    }
  }
}

void main();
