# EDUMIND — HỒ SƠ BỐI CẢNH DỰ ÁN & QUY CHUẨN PHỐI HỢP ĐA AI (AI CONTEXT FILE)

> **Mục đích tài liệu:** File này là **Nguồn sự thật duy nhất (Single Source of Truth)** dùng để nạp ngữ cảnh cho các AI tham gia dự án EduMind (AI Điều phối / System Analyst, AI Thiết kế / Thực thi, và AI QA Tester). Đọc kỹ toàn bộ tài liệu trước khi thiết kế, viết code hoặc kiểm thử.

---

## 1. THÔNG TIN NHANH (PROJECT SNAPSHOT)

* **Tên dự án:** EduMind — AI-Powered Personal Learning Ecosystem
* **Phiên bản tài liệu:** `v1.0` (Cập nhật ngày 21/12/2026)
* **Trạng thái hiện tại:** **Onboarding & Khóa phạm vi** — Chưa có mã nguồn (chưa audit repository), chưa sửa/viết dòng code nào.
* **Tài liệu gốc:** `EduMind Product Vision & Scope v1.0.docx`
* **Đối tượng người dùng đầu tiên:** Sinh viên đại học / cao đẳng (18–25 tuổi) tự học song song với học chính khóa hoặc làm thêm part-time.
* **Câu hỏi trung tâm sản phẩm cần giải quyết:** *"Hôm nay tôi nên học gì và học lúc nào?"*
* **Vòng lặp giá trị cốt lõi:**
  `Tài liệu / Đề mục học` → `Nhiệm vụ học (Deadline, Thời lượng, Ưu tiên)` → `Lịch học khả thi` → `Học tập & Đánh giá (Quiz/Flashcards)` → `Theo dõi tiến độ & Điều chỉnh kế hoạch`

---

## 2. MÔ HÌNH PHỐI HỢP ĐA AI & PHÂN VAI

Dự án vận hành theo quy trình **4 bên — 3 cổng kiểm soát chất lượng (Quality Gates)**:

```text
[B1] Project Manager (Giao mục tiêu / Chốt phạm vi)
  ↓
[B2] AI Điều phối & System Analyst (Viết Prompt thiết kế đầy đủ ràng buộc)
  ↓
[B3] AI Thiết kế / Thực thi (Thực hiện UI/UX, luồng, ERD/API hoặc code)
  ↓
[B4] AI Điều phối Review (Gate 1 — Chấm điểm theo tiêu chí)
  ├── Chưa đạt → Xuất Lệnh Tùy Chỉnh (Refinement Prompt) quay lại [B3]
  └── Đạt Gate 1 ↓
[B5] AI QA Tester (Gate 2 — Kiểm thử độc lập, edge cases, bảo mật, AI safety)
  ├── Phát hiện Bug → Phân tích nguyên nhân & quay lại [B2]/[B3] sửa
  └── QA Pass (0 lỗi Critical/High) ↓
[B6] Project Manager Phê duyệt (Gate 3 — Dựa trên Báo cáo 11 mục)
```

### Quy tắc vàng cho từng AI
* **Project Manager (PM):** Không trực tiếp code; là người ra quyết định cuối cùng về phạm vi, định hướng và phê duyệt hoàn thành.
* **AI Điều phối (System Analyst / Prompt Architect):** Viết Prompt, kiểm tra độc lập, ra lệnh tùy chỉnh, đóng gói hồ sơ QA và lập báo cáo 11 mục. Không tự ý đổi phạm vi.
* **AI Thiết kế (Design / Execution AI):** Chỉ làm đúng phạm vi trong Prompt. **Tuyệt đối giữ nguyên** các phần đã chốt ở vòng trước khi nhận Lệnh Tùy Chỉnh. Nếu thiếu thông tin, liệt kê giả định ở cuối thay vì tự bịa nghiệp vụ.
* **AI QA Tester:** Kiểm thử độc lập dựa trên User Stories, Acceptance Criteria, trường hợp biên (edge cases), bảo mật quyền riêng tư và nguyên tắc an toàn AI.

---

## 3. HIỂU BIẾT SẢN PHẨM (PRODUCT UNDERSTANDING)

### 3.1 Tuyên bố vấn đề (Problem Statement)
Sinh viên đại học/cao đẳng khó tự tổ chức việc học cá nhân do:
1. Tài liệu học quá nhiều và rải rác (Drive, email, ghi chú giấy).
2. Thiếu hệ thống phân loại và lộ trình rõ ràng.
3. Lịch học chính khóa, làm thêm và sinh hoạt biến động liên tục khiến kế hoạch dễ đổ vỡ.
4. Hậu quả: Nhanh quên kiến thức, bỏ dở kế hoạch, áp lực tích lũy tăng cao.

### 3.2 Persona mẫu (Dùng làm dữ liệu kiểm thử chuẩn)
* **Quang (21 tuổi — Sinh viên CNTT làm part-time):** Học chính khóa ~40h/tuần, làm thêm buổi tối và cuối tuần; dùng Google Calendar và Google Drive tách rời nhau; hay lỡ hẹn học do ca làm đổi đột xuất. Múi giờ `Asia/Ho_Chi_Minh`.
* **Lan (Sinh viên Kinh tế):** Dùng để test kịch bản cảnh báo sức khỏe (ngủ ít dưới 6 tiếng) và khung giờ học buổi sáng.

### 3.3 Lợi thế cạnh tranh (So với công cụ hiện có)
* **Notion / Trello / Todoist:** Mạnh lưu trữ hoặc quản lý task rời rạc nhưng thiếu AI xếp lịch và ôn tập.
* **Google Calendar / Reclaim / Akiflow:** Mạnh quản lý lịch nhưng không gắn với tài liệu học tập và đánh giá kiến thức.
* **Anki / Quizlet:** Mạnh flashcards/spaced repetition nhưng tách rời lịch học và kho tài liệu lớn.
* **NotebookLM / LLM Chatbots:** Mạnh hỏi đáp tài liệu nhưng thiếu lịch biểu khả thi và lộ trình theo dõi tiến độ.
* **→ EduMind kết nối tất cả trong cùng một ngữ cảnh học tập cá nhân.**

### 3.4 Non-Goals (Chủ động KHÔNG làm ở MVP)
* Học nhóm trực tuyến, hội nghị video.
* Mạng xã hội học tập.
* Ghi âm bài giảng.
* Chẩn đoán y khoa / tâm lý / dinh dưỡng.
* Tự ý xóa tài liệu hoặc tự động ghi đè lịch học khi chưa hỏi người dùng.

---

## 4. CẤU TRÚC HỆ THỐNG: 5 PHÂN HỆ & 15 MODULE KỸ THUẬT

| Phân hệ (Tài liệu v1.0) | Module kỹ thuật (Master Prompt) | Trạng thái Code |
| :--- | :--- | :--- |
| **1. Smart Planner** | `Authentication`, `User Profile`, `Task Management`, `Calendar Management`, `AI Task Analyzer`, `Smart Planner`, `Scheduling Engine`, `Notification` | `Unknown / Needs Verification` |
| **2. Knowledge Hub** | `Knowledge Hub`, `RAG Chatbot` | `Unknown / Needs Verification` |
| **3. AI Learning Path** | `Learning Path` | `Unknown / Needs Verification` |
| **4. Learning Assessment** | `Learning Assessment`, `Spaced Repetition` | `Unknown / Needs Verification` |
| **5. Learning Analytics** | `Learning Analytics` | `Unknown / Needs Verification` |
| **Thành phần điều phối chung** | `EduMind AI Agent` | `Unknown / Needs Verification` |

---

## 5. PHẠM VI MVP (MoSCoW) & USER STORIES

### 5.1 Phân loại MoSCoW (Mục 12 tài liệu v1.0)
* **Must-have (Bắt buộc — 8 mục):**
  1. Đăng ký / đăng nhập tài khoản.
  2. Hồ sơ người dùng (thông tin cơ bản, môn học, mục tiêu, giờ ngủ/khung giờ ưa thích).
  3. Quản lý danh sách nhiệm vụ (tên, deadline, thời lượng ước tính, độ ưu tiên).
  4. Quản lý lịch cá nhân cố định (lớp học cố định, giờ làm thêm).
  5. Đề xuất lịch học (AI Planner + Scheduling Engine) dựa trên nhiệm vụ và lịch cố định.
  6. Xem & chỉnh sửa lịch đề xuất (xác nhận trước khi lưu).
  7. Theo dõi tiến độ cơ bản (nhiệm vụ hoàn thành, thời gian đã học).
  8. Thông báo nhắc học hoặc thay đổi lịch (Notification).
* **Should-have (Nên có — 5 mục):**
  1. Kho tri thức ban đầu (upload PDF/DOC).
  2. RAG Chatbot cơ bản cho tài liệu (có trích dẫn nguồn).
  3. Tạo câu hỏi trắc nghiệm tự động từ tài liệu (Quiz generator).
  4. Flashcards / Spaced Repetition.
  5. Phân tích tiến trình nâng cao (biểu đồ thời gian học, tỷ lệ hoàn thành).
* **Could-have (Có thể có — 3 mục):**
  1. Lộ trình học cá nhân (AI Learning Path) giai đoạn đầu.
  2. Kéo-thả nhiệm vụ lên lịch.
  3. Chat UI tổng hợp thông tin giữa các module.

### 5.2 User Stories mẫu
* **Story 1 (Smart Planner):** Nhập nhiệm vụ (*"Học Python – 2 giờ"*, deadline 3 ngày, ưu tiên cao) + lịch cố định → Hệ thống đề xuất lịch tuần khả thi, **không trùng lịch cố định**, đáp ứng thời lượng/ưu tiên và cho phép chỉnh sửa.
* **Story 2:** *(Bị khuyết trong bản tài liệu nguồn — cần PM bổ sung, dự kiến liên quan đến điều chỉnh lịch đột xuất).*
* **Story 3 (Knowledge Hub RAG):** Tải PDF → Hỏi nội dung → AI trả lời dựa trên tài liệu kèm **trích dẫn nguồn/số trang**; nếu không có thông tin phải báo *"không đủ thông tin"*.
* **Story 4 (Spaced Repetition):** Gợi ý ôn tập ngắt quãng sau khi học xong chủ đề (ví dụ 1 tuần sau nhắc ôn flashcards môn Cơ sở dữ liệu).

---

## 6. NGUYÊN TẮC KIẾN TRÚC, AI SAFETY & SCHEDULING ENGINE

### 6.1 Năm nguyên tắc AI Agent bắt buộc
1. **Human-in-the-loop:** Hành động nhạy cảm (xóa tài liệu, đổi mục tiêu, ghi đè khung giờ đã khóa, áp dụng lịch mới) **bắt buộc chờ người dùng xác nhận**.
2. **Explainability (Giải thích được):** Mọi đề xuất thay đổi lịch đều phải nêu lý do cụ thể dễ hiểu.
3. **Logging & Rollback:** Ghi nhật ký mọi đề xuất/hành động của AI và cho phép hoàn tác (khôi phục lịch cũ).
4. **Humane UX (Nhân văn):** Cảnh báo quá tải/ngủ ít chỉ dừng ở mức khuyến nghị thân thiện; **không tự ý hủy nhiệm vụ** của người dùng.
5. **Autonomy Limits:** AI là trợ lý hỗ trợ, không làm thay toàn bộ quyết định của người học.

### 6.2 Quy tắc Smart Planner & Scheduling Engine
> **Nguyên tắc vàng:** **AI Planner** chỉ phân tích đầu vào và đề xuất; **Scheduling Engine** (thuật toán quy tắc cố định ở backend) chịu trách nhiệm kiểm tra tính khả thi thực tế của lịch.

* **Ràng buộc cứng (Hard Constraints):**
  * Không xếp đè sự kiện cố định (lớp học, ca làm thêm).
  * Đảm bảo hoàn thành trước deadline.
  * Tôn trọng thời gian chuyển tiếp (đệm di chuyển giữa 2 hoạt động).
* **Ràng buộc mềm (Soft Constraints):**
  * Mức độ ưu tiên công việc.
  * Khung giờ học ưa thích.
  * Giới hạn học liên tục (ví dụ: sau 90 phút học gợi ý nghỉ 10 phút).
  * Giấc ngủ (Sleep Guardrails): Không xếp học vào giờ ngủ đã thiết lập; nếu tổng giờ ngủ < 6h thì cảnh báo và yêu cầu người dùng xác nhận.
* **Xử lý xung đột (Conflict Resolution):** Giữ nguyên nhiệm vụ quan trọng hoặc đã khóa (`is_locked`); di chuyển nhiệm vụ ưu tiên thấp sang khung trống khác; nếu hết chỗ thì cảnh báo để người dùng tự quyết định.

### 6.3 Knowledge Hub & RAG (Giai đoạn 2)
* Hỗ trợ PDF, DOCX, PPTX, ảnh (OCR), link web, ghi chú.
* Phân mảnh (chunking) kèm metadata (tên file, số trang).
* Chống bịa thông tin (Anti-hallucination): Chỉ trả lời dựa trên ngữ cảnh đã truy xuất, bắt buộc trích dẫn nguồn; không có thì báo rõ *"Không tìm thấy đáp án trong tài liệu"*. Có nút báo lỗi câu trả lời.

### 6.4 Nguyên tắc kỹ thuật & Bảo mật bắt buộc
* Cô lập dữ liệu theo `user_id` (tài khoản A tuyệt đối không xem/sửa dữ liệu tài khoản B).
* Mã hóa khi truyền tải (HTTPS) và lưu trữ; mật khẩu băm một chiều.
* Không hardcode API key, mật khẩu hoặc thông tin nhạy cảm.
* Lưu thời gian chuẩn UTC kèm múi giờ người dùng (mặc định `Asia/Ho_Chi_Minh`).
* Đầy đủ validation, xử lý lỗi, unit test và integration test cho logic lõi.
* Không dùng dữ liệu giả/chức năng giả để báo hoàn thành.

---

## 7. LỘ TRÌNH PHÁT TRIỂN (ROADMAP 4 GIAI ĐOẠN)

1. **Giai đoạn 1 — Core MVP (3–6 tháng):** Auth, User Profile, Task, Calendar, AI Planner & Scheduling Engine cơ bản, Tiến độ cơ bản, Notification.
2. **Giai đoạn 2 — Knowledge Intelligence (4–6 tháng):** Knowledge Hub (PDF/DOC/Ảnh OCR), RAG Chatbot có trích dẫn, Quiz & Flashcards cơ bản.
3. **Giai đoạn 3 — Adaptive Learning (6–9 tháng):** AI Learning Path cá nhân hóa, Assessment nâng cao, Spaced Repetition Scheduling, AI Learning Insights.
4. **Giai đoạn 4 — Learning Ecosystem (12+ tháng):** Học nhóm, đồng bộ Google Calendar/Microsoft Exchange, app di động iOS/Android, AI nâng cao.

---

## 8. CÁC ĐIỂM MÂU THUẪN & CÂU HỎI ĐANG CHỜ PM CHỐT

Trước khi chốt thiết kế chi tiết hoặc viết code, cần ghi nhận **5 điểm lệch/khuyết** trong tài liệu nguồn:
1. **Phạm vi MVP:** Mục 9 gộp Smart Planner + Knowledge Hub, nhưng Mục 12 (MoSCoW) xếp Knowledge Hub vào *Should-have* và Mục 22 đẩy sang *Giai đoạn 2*.
2. **Khuyết nội dung tài liệu nguồn:** Thiếu `Story 2` và một số chi tiết phụ ở bản trích xuất ban đầu.
3. **Xác nhận lịch tự động vs thủ công:** Đề xuất thống nhất cho MVP là **100% Draft → Preview/Diff → Confirm** (không tự ghi đè ngầm).
4. **Kiến trúc Microservices vs Modular Monolith:** Đề xuất nhóm nhỏ dùng **Modular Monolith** cho MVP (đơn giản, dễ test, rẻ) thay vì microservices quá sớm.
5. **Chưa có repository & số liệu NFR định lượng:** Chưa chốt tech stack, ngân sách API AI/tháng, số người dùng Beta đồng thời.

### Checklist 7 Quyết định chờ PM phê duyệt (`Q1 → Q7`)
* `Q1`: Vai trò & công cụ cụ thể của AI Thiết kế (UI/UX, Kiến trúc/API, hay cả Code).
* `Q2`: Trạng thái mã nguồn (Gửi repo hiện có để Audit hay làm mới từ đầu — Greenfield).
* `Q3`: Chốt phạm vi Core MVP (A: Thuần Quản lý thời gian hay B: Gồm luôn RAG cơ bản).
* `Q4`: Quy tắc xác nhận lịch (A: Bắt buộc xác nhận 100% hay B: Có công tắc tự động).
* `Q5`: Bổ sung bản đầy đủ `Product Vision & Scope v1.0.docx` (nếu có).
* `Q6`: Nền tảng ưu tiên (Web Responsive + Modular Monolith).
* `Q7`: Thông số mặc định (Email/password trước, Notification trong app, Sprint 2 tuần).

---

## 9. CHUẨN ĐẦU RA KHI BÁO CÁO (11 MỤC BẮT BUỘC)

Mỗi khi hoàn thành một tính năng/module, báo cáo trình PM bắt buộc có đủ 11 mục:
1. `Feature Name`
2. `Requirement`
3. `Files Changed`
4. `Implementation Summary`
5. `API hoặc Database Changes`
6. `Tests Performed`
7. `Test Results`
8. `Known Issues`
9. `Limitations`
10. `Instructions for QA Tester`
11. `Definition of Done`

---
*Hết tài liệu bối cảnh. Khi nhận nhiệm vụ mới, hãy xác nhận bạn đã hiểu rõ vai trò, phạm vi và các ràng buộc an toàn ở trên trước khi thực thi.*