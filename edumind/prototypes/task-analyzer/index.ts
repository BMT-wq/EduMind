import 'dotenv/config';
import { analyzeTask } from './analyzer.js';
import { TaskAnalysisSchema } from './schema.js';
import type { AnalyzeInput } from './prompt.js';

interface TestCase {
  label: string;
  input: AnalyzeInput;
}

const TEST_CASES: TestCase[] = [
  {
    label: '1. Bài tập RÕ RÀNG',
    input: {
      subject: 'Kinh tế vĩ mô',
      deadline: '2026-12-25',
      description:
        'Viết báo cáo 10 trang về lạm phát Việt Nam giai đoạn 2020-2024, dùng số liệu từ Tổng cục Thống kê, có biểu đồ và danh mục tài liệu tham khảo, nộp file PDF qua LMS.',
    },
  },
  {
    label: '2. Đồ án MƠ HỒ',
    input: {
      subject: 'Công nghệ phần mềm',
      deadline: '2026-12-30',
      description:
        'Làm đồ án môn học về một ứng dụng web, nhóm 4 người, cuối kỳ demo trước lớp.',
    },
  },
  {
    label: '3. Mô tả QUÁ NGẮN',
    input: { description: 'Làm bài tập lớn.' },
  },
];

/** Tự kiểm tra schema bằng dữ liệu xấu/tốt — chạy trước khi gọi API, không cần mạng. */
function selfCheck(): void {
  const valid = {
    taskTitle: 'Báo cáo lạm phát',
    steps: [
      { orderIndex: 1, title: 'Thu thập số liệu', estimatedMinutes: 90 },
      { orderIndex: 2, title: 'Viết báo cáo', estimatedMinutes: 180 },
    ],
    ambiguities: [],
    confidence: 0.9,
  };
  console.assert(TaskAnalysisSchema.safeParse(valid).success, 'schema từ chối dữ liệu hợp lệ');

  const badStepMinutes = structuredClone(valid);
  badStepMinutes.steps[0]!.estimatedMinutes = 10;
  console.assert(!TaskAnalysisSchema.safeParse(badStepMinutes).success, 'schema bỏ lọt bước < 15 phút');

  const badOrder = structuredClone(valid);
  badOrder.steps[1]!.orderIndex = 3;
  console.assert(!TaskAnalysisSchema.safeParse(badOrder).success, 'schema bỏ lọt orderIndex không liên tục');

  const badConfidence = { ...valid, confidence: 1.5 };
  console.assert(!TaskAnalysisSchema.safeParse(badConfidence).success, 'schema bỏ lọt confidence > 1');
}

function printResult(tc: TestCase, result: Awaited<ReturnType<typeof analyzeTask>>): void {
  console.log(`\n=== ${tc.label} ===`);
  console.log(`Mô tả: ${tc.input.description}`);

  if (!result.ok) {
    console.log(`❌ [${result.error.code}] ${result.error.message}`);
    if (result.error.details) console.log(`   Chi tiết: ${result.error.details}`);
    console.log('→ Fallback: hiển thị form nhập tay cho sinh viên (NFR-REL-01).');
    return;
  }

  const { data, attempts } = result;
  const total = data.steps.reduce((sum, step) => sum + step.estimatedMinutes, 0);

  console.log(`✅ ${data.taskTitle}`);
  console.log(`   Độ tự tin: ${Math.round(data.confidence * 100)}% | Số lần gọi: ${attempts}`);
  for (const step of data.steps) {
    console.log(`   ${step.orderIndex}. ${step.title} — ${step.estimatedMinutes} phút`);
  }
  console.log(`   Tổng: ${total} phút (~${(total / 60).toFixed(1)} giờ)`);
  console.log(
    data.ambiguities.length > 0
      ? `   Cần hỏi lại:\n${data.ambiguities.map((a) => `     - ${a}`).join('\n')}`
      : '   Không có điểm mơ hồ.',
  );
}

async function main(): Promise<void> {
  selfCheck();

  for (const tc of TEST_CASES) {
    printResult(tc, await analyzeTask(tc.input));
  }
}

void main();
