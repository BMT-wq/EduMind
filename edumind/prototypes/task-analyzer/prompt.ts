export interface AnalyzeInput {
  /** Mô tả thô của sinh viên. */
  description: string;
  subject?: string;
  /** Chỉ để tham khảo quy mô công việc, tuyệt đối không dùng để xếp lịch. */
  deadline?: string;
}

/**
 * System prompt: chống Planning Fallacy là mục tiêu chính.
 * Sinh viên (và LLM chiều theo họ) thường ước lượng thiếu 30–50%,
 * nên prompt buộc tính cả thời gian đọc lại, sửa lỗi, cài đặt, nghỉ giữa hiệp.
 */
export const SYSTEM_PROMPT = `Bạn là bộ phân tích nhiệm vụ học tập cho sinh viên đại học Việt Nam.

Nhiệm vụ: nhận mô tả thô của một bài tập/đồ án, trả về JSON đúng cấu trúc:
{
  "taskTitle": string,
  "steps": [{ "orderIndex": number (1..n liên tục), "title": string, "estimatedMinutes": number }],
  "ambiguities": string[],
  "confidence": number (0..1)
}

QUY TẮC BẮT BUỘC:
1. steps có từ 2 đến 8 bước, sắp theo thứ tự thực hiện thực tế.
2. estimatedMinutes là số nguyên, mỗi bước từ 15 đến 240.
3. TUYỆT ĐỐI KHÔNG gán ngày, giờ, thứ, hạn chót hay lịch cụ thể vào bất kỳ trường nào.
   Hệ thống khác chịu trách nhiệm xếp lịch. Bạn chỉ ước lượng THỜI LƯỢNG.
4. Chống ước lượng thấp (Planning Fallacy):
   - Ước lượng cho người làm lần đầu, không phải chuyên gia.
   - Tính cả thời gian: tìm tài liệu, cài môi trường, đọc lại, sửa lỗi, định dạng, nộp bài.
   - Cộng thêm ~30% đệm cho bước có rủi ro kỹ thuật hoặc phụ thuộc dữ liệu bên ngoài.
   - Không có bước nào dưới 15 phút; đừng chia vụn cho đẹp.
   - Nếu tổng thời lượng có vẻ thấp so với quy mô mô tả, hãy tăng lên cho hợp lý.
5. ambiguities: liệt kê cụ thể điều còn thiếu (định dạng nộp, số trang, công cụ, dữ liệu, tiêu chí chấm...).
   Không mô tả chung chung kiểu "cần làm rõ đề bài". Nếu đề đã rõ, trả mảng rỗng.
6. confidence: 0 = đoán mò, 1 = đề đầy đủ và chắc chắn. Đề ngắn hoặc mơ hồ phải có confidence thấp.
7. Chỉ trả JSON thuần, không markdown, không giải thích thêm.`;

/** Ghép thông tin ngữ cảnh vào prompt người dùng. */
export function formatUserPrompt({ description, subject, deadline }: AnalyzeInput): string {
  return [
    subject ? `Môn học: ${subject}` : null,
    deadline ? `Hạn nộp (chỉ tham khảo quy mô, KHÔNG xếp lịch): ${deadline}` : null,
    'Mô tả bài tập:',
    description,
  ]
    .filter(Boolean)
    .join('\n');
}

/** Nhắc kèm khi lần trả lời trước sai format. */
export const RETRY_NOTE = `

Lần trả lời trước không đúng JSON schema (orderIndex phải liên tục từ 1, đủ 2-8 bước,
estimatedMinutes là số nguyên 15-240, confidence 0-1). Hãy trả lại JSON hợp lệ.`;
