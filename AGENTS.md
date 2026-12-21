# AGENTS.md — Quy tắc làm việc cho EduMind (OpenCode)

## Dự án
- **EduMind** — AI-Powered Personal Learning Ecosystem cho sinh viên đại học/cao đẳng (18–25 tuổi).
- Câu hỏi cốt lõi sản phẩm: **"Hôm nay tôi nên học gì?"**

## Phạm vi Giai đoạn 1 (Core MVP) — 8 mục Must-have
1. Auth (đăng ký/đăng nhập).
2. Hồ sơ người dùng (thông tin cơ bản, môn học, mục tiêu, giờ ngủ/khung giờ ưa thích).
3. Quản lý nhiệm vụ (tên, deadline, thời lượng, ưu tiên).
4. Lịch cá nhân cố định & khung giờ khóa.
5. Tự động đề xuất lịch (AI Planner + Scheduling Engine).
6. Xem/so sánh/chỉnh sửa lịch đề xuất (xác nhận trước khi lưu).
7. Theo dõi tiến độ cơ bản (nhiệm vụ hoàn thành, giờ đã học).
8. Thông báo nhắc học/thay đổi lịch.

## Non-Goals (CẤM thêm vào Giai đoạn 1)
- Knowledge Hub / Upload PDF-DOC, RAG Chatbot, Quiz Generator, Flashcards/Spaced Repetition.
- AI Learning Path, kéo-thả lịch nâng cao, Chat UI tổng hợp.
- Học nhóm, video call, mạng xã hội học tập, ghi âm bài giảng.
- Tích hợp Google Calendar/Meet bên ngoài.
- Kiến trúc Microservices.

## Kiến trúc & Bảo mật
- **Modular Monolith** (Web Responsive). Không microservices ở MVP.
- Tách biệt **AI Planner** (phân tích/ngôn ngữ/giải thích) khỏi **Scheduling Engine** (ràng buộc/quy tắc xác định).
- Cô lập dữ liệu theo `ownerId = userId` cho mọi dữ liệu cá nhân. Private-by-default.
- HTTPS, mã hóa lưu trữ, mật khẩu băm một chiều. Không hardcode API key/secret; không lưu secret trong repo.
- Thời gian lưu chuẩn UTC + múi giờ người dùng (mặc định `Asia/Ho_Chi_Minh`).

## An toàn AI & UX (bắt buộc)
- **100% Draft Mode (Human-in-the-loop):** mọi đề xuất lịch là bản nháp; người dùng xem trước, so sánh Cũ/Mới, xác nhận rồi mới lưu.
- Không ghi đè giờ khóa/lịch cố định. Không tự xóa nhiệm vụ. Phải phát hiện Stale Draft (bản nháp cũ) trước khi áp dụng.
- Có **Explainability** (lý do thay đổi), **Activity Log** và **Rollback**.
- Cảnh báo quá tải/ngủ ít chỉ ở mức khuyến nghị; không tự hủy việc của người dùng.

## Quy trình làm việc
- Không tự ý viết code khi chưa có lệnh triển khai mới từ PM.
- Không sửa phần đã chốt ở vòng trước nếu không có Lệnh Tùy Chỉnh (`EM-REFINE-XXX`).
- Mọi thay đổi phải báo cáo rõ: file đã tạo/sửa, giả định, giới hạn.
- Khi thiếu thông tin: liệt kê giả định ở cuối, không tự bịa nghiệp vụ hay tự chấm "Đạt QA".
- Không tạo file `.env`, không nhúng API key/secret, không cài package khi chưa được yêu cầu.
