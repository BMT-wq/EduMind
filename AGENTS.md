# ==============================================================================

# EDUMIND — MASTER PROJECT CONTEXT & TECHNICAL SPECIFICATION (FOR AI CODING AGENTS)

# ==============================================================================

# Phiên bản: 1.0 (Khóa chặt phạm vi MVP từ Giai đoạn 1 & 2 - Tuần 1 đến Tuần 8)

# Mục đích: Tài liệu ngữ cảnh gốc cho OpenCode / AI Coding Agents nắm rõ kiến trúc,

# quy tắc nghiệp vụ, schema dữ liệu, API và lộ trình thực thi của dự án EduMind.



--------------------------------------------------------------------------------

1. TỔNG QUAN SẢN PHẨM & MỤC TIÊU CỐT LÕI

--------------------------------------------------------------------------------

- Tên dự án: EduMind

- Bài toán giải quyết: Hỗ trợ sinh viên đại học/cao đẳng quản lý và tối ưu lịch tự học, khắc phục:

  (1) Ngụy biện lập kế hoạch (Planning Fallacy - ước lượng thời gian ngắn hơn thực tế).

  (2) Sự tách rời giữa danh sách việc cần làm (Task) và quỹ giờ rảnh thực tế (Calendar) gây xung đột deadline & quá tải.

  (3) Sự thiếu minh bạch ("hộp đen") của các công cụ AI tự động ghi đè lịch.

- Nguyên tắc vận hành cốt lõi:

  "AI hiểu ngữ cảnh và đề xuất -> Scheduling Engine kiểm tra ràng buộc/xung đột -> Người dùng quyết định cuối cùng (Human-in-the-loop)."



--------------------------------------------------------------------------------

2. PHẠM VI MVP (IN-SCOPE VS. OUT-OF-SCOPE) — TUYỆT ĐỐI TUÂN THỦ

--------------------------------------------------------------------------------

[IN-SCOPE — BẮT BUỘC XÂY DỰNG]

1. Xác thực & Phân quyền (Auth): Đăng ký, đăng nhập, quản lý phiên JWT, tách biệt dữ liệu từng user.

2. Hồ sơ & Ngữ cảnh học tập (User Context): Khai báo khung giờ khả dụng trong tuần, khung giờ học ưu tiên, giới hạn giờ tự học tối đa/ngày, múi giờ (IANA timezone).

3. Quản lý Nhiệm vụ (Tasks): CRUD Task và các bước con (TaskStep) với deadline, thời lượng ước tính, thời lượng thực tế, mức ưu tiên, trạng thái.

4. Quản lý Lịch cố định (Calendar): CRUD FixedEvent (lịch học trên lớp, thi, làm thêm) đánh dấu khung giờ bất khả xâm phạm.

5. AI Task Analyzer: Phân rã mô tả bài tập ngôn ngữ tự nhiên thành các TaskStep có cấu trúc JSON chuẩn kèm đánh giá độ mơ hồ (ambiguities, confidence).

6. AI Planner: Gợi ý thứ tự ưu tiên phân bổ nhiệm vụ và sinh giải thích ngắn gọn cho từng khối học.

7. Scheduling Engine (Validator & Optimizer): Bộ xử lý logic xác định (deterministic) kiểm tra ràng buộc cứng/mềm, phát hiện xung đột, trả về trạng thái INFEASIBLE kèm số giờ thiếu nếu quỹ giờ không đáp ứng.

8. Human-in-the-loop Review: Giao diện xem trước đề xuất (PROPOSED), chỉnh sửa khung giờ, phê duyệt (CONFIRMED) hoặc từ chối (REJECTED).

9. Theo dõi tiến độ & Tái lập lịch (Progress & Replanning Loop): Ghi nhận thời gian thực tế (Planned vs. Actual), xử lý trễ hạn/bỏ lỡ/lịch bận đột xuất và tính toán lại lịch cho phần việc còn tồn đọng.

10. Thông báo (Notifications): Nhắc sắp đến giờ học Confirmed, cảnh báo deadline hoặc xung đột mới.



[OUT-OF-SCOPE — TUYỆT ĐỐI KHÔNG CODE TRONG MVP]

- KHÔNG làm RAG, đọc/tóm tắt file PDF/slide bài giảng.

- KHÔNG làm ghi âm, chuyển ngữ buổi học/họp.

- KHÔNG làm tính năng học nhóm, chia sẻ lịch đa người dùng.

- KHÔNG làm đồng bộ 2 chiều với Google Calendar / LMS bên ngoài.

- KHÔNG làm Native Mobile App (chỉ làm Web Responsive).



--------------------------------------------------------------------------------

3. 5 QUY TẮC NGHIỆP VỤ BẤT BIẾN (BUSINESS RULES)

--------------------------------------------------------------------------------

- BR-01 (Phân tách AI & Engine): AI chỉ phân rã task và đề xuất ưu tiên/giải thích. Scheduling Engine là bên duy nhất kiểm tra ràng buộc cứng/mềm và xác thực tính hợp lệ. AI KHÔNG tự ý xác nhận lịch.

- BR-02 (Human-in-the-loop): Mọi lịch trình tạo ra đều ở trạng thái PROPOSED. Tuyệt đối KHÔNG tự lưu thành CONFIRMED nếu chưa có thao tác phê duyệt tường minh của người dùng.

- BR-03 (Bất khả xâm phạm ràng buộc cứng): Lịch CONFIRMED không được trùng FixedEvent, không nằm ngoài khung giờ khả dụng (weekly_slots) và không vượt quá giới hạn giờ học tối đa/ngày (max_daily_minutes).

- BR-04 (Minh bạch trạng thái bất khả thi): Khi tổng thời lượng nhiệm vụ vượt quỹ giờ trống trước deadline, hệ thống bắt buộc trả về trạng thái INFEASIBLE kèm số giờ thiếu và lý do cụ thể. Tuyệt đối không âm thầm cắt bớt task hoặc xếp chồng giờ.

- BR-05 (Tách biệt dữ liệu người dùng): Mọi dữ liệu thuộc quyền sở hữu riêng của từng user_id; luôn kiểm tra quyền sở hữu ở tầng API (chống IDOR).



--------------------------------------------------------------------------------

4. KIẾN TRÚC KỸ THUẬT & TECH STACK CHUẨN

--------------------------------------------------------------------------------

Hệ thống tách bạch thành 4 khối độc lập:

1. Frontend: React / Next.js + TypeScript + Tailwind CSS (Responsive Desktop >= 1280px & Mobile >= 375px).

2. Backend Core: Node.js + NestJS + TypeScript + PostgreSQL + Prisma ORM.

3. AI Module (AI Orchestrator): Tích hợp LLM API (ví dụ @google/genai), quản lý prompt version, ép kiểu đầu ra bằng Zod Schema Validation, timeout <= 10s, retry tối đa 1 lần, có cơ chế fallback nhập tay/xếp lịch cơ bản khi AI lỗi.

4. Scheduling Engine: Module thuật toán thuần TypeScript (deterministic, không phụ thuộc LLM), chạy kiểm tra ràng buộc < 1.5s cho <= 50 tasks.



Cấu trúc thư mục dự án (Monorepo):

edumind/

├── prototypes/                  # Giai đoạn 3 (Tuần 9-12): Thử nghiệm độc lập AI & Thuật toán

│   ├── task-analyzer/           # Tuần 9: Phân rã task -> JSON Schema (Zod)

│   ├── ai-planner/              # Tuần 10: Sinh đề xuất kế hoạch & giải thích

│   └── scheduling-engine/       # Tuần 11: Thuật toán kiểm tra ràng buộc & Infeasible

├── backend/                     # Giai đoạn 4 (Tuần 13-16): NestJS + Prisma + PostgreSQL

│   ├── prisma/schema.prisma

│   └── src/modules/             # auth, user-context, tasks, calendar, ai-orchestrator, scheduling, notifications

└── frontend/                    # Giai đoạn 5 (Tuần 17-20): React / Next.js



--------------------------------------------------------------------------------

5. MÔ HÌNH CƠ SỞ DỮ LIỆU CHUẨN 3NF (8 BẢNG CỐT LÕI - POSTGRESQL / PRISMA)

--------------------------------------------------------------------------------

1. users:

   - id (UUID, PK), email (VARCHAR, UNIQUE), password_hash (TEXT), full_name (VARCHAR), timezone (VARCHAR - IANA), created_at (TIMESTAMPTZ)

2. availability_profiles (1:1 với users):

   - id (UUID, PK), user_id (UUID, FK/UNIQUE), weekly_slots (JSONB), preferred_windows (JSONB), max_daily_minutes (INT, CHECK 30..960)

3. fixed_events (1:N với users):

   - id (UUID, PK), user_id (UUID, FK), title (VARCHAR), category (ENUM: CLASS, EXAM, WORK, PERSONAL), start_at (TIMESTAMPTZ), end_at (TIMESTAMPTZ, CHECK > start_at), recurrence_rule (VARCHAR, nullable)

4. tasks (1:N với users):

   - id (UUID, PK), user_id (UUID, FK), title (VARCHAR), description (TEXT), subject (VARCHAR), deadline_at (TIMESTAMPTZ), est_minutes (INT), actual_minutes (INT, default 0), priority (SMALLINT), status (ENUM: TODO, SCHEDULED, IN_PROGRESS, COMPLETED, OVERDUE)

5. task_steps (1:N với tasks, ON DELETE CASCADE):

   - id (UUID, PK), task_id (UUID, FK), title (VARCHAR), order_index (INT), est_minutes (INT), is_completed (BOOLEAN)

6. schedule_proposals (1:N với users):

   - id (UUID, PK), user_id (UUID, FK), status (ENUM: DRAFT, INFEASIBLE, PROPOSED, CONFIRMED, REJECTED, SUPERSEDED), feasibility (ENUM: FEASIBLE, INFEASIBLE), summary (TEXT), created_at (TIMESTAMPTZ)

7. study_blocks (1:N với schedule_proposals ON DELETE CASCADE; N:1 với tasks/task_steps):

   - id (UUID, PK), proposal_id (UUID, FK), task_id (UUID, FK), step_id (UUID, FK, nullable), start_at (TIMESTAMPTZ), end_at (TIMESTAMPTZ), planned_min (INT), actual_min (INT, nullable), rationale (TEXT), completion_status (ENUM: PENDING, COMPLETED, PARTIAL, MISSED)

8. progress_logs & ai_interaction_logs (Phục vụ Replanning & Đo lường thực nghiệm):

   - progress_logs: id (UUID, PK), user_id (UUID, FK), block_id (UUID, FK), status (ENUM), actual_min (INT), delay_reason (TEXT), recorded_at (TIMESTAMPTZ)

   - ai_interaction_logs: id (UUID, PK), user_id (UUID, FK), proposal_id (UUID, FK, nullable), module (VARCHAR), prompt_ver (VARCHAR), model (VARCHAR), tokens_in (INT), tokens_out (INT), latency_ms (INT), valid_schema (BOOLEAN), user_action (ENUM: ACCEPTED, EDITED, REJECTED, nullable), created_at (TIMESTAMPTZ)



--------------------------------------------------------------------------------

6. VÒNG ĐỜI TRẠNG THÁI & LUỒNG GIAO DỊCH QUAN TRỌNG

--------------------------------------------------------------------------------

- Vòng đời ScheduleProposal:

  DRAFT -> INFEASIBLE (nếu thiếu quỹ giờ) HOẶC PROPOSED (hợp lệ, chờ duyệt).

  PROPOSED -> CONFIRMED (khi user Approve) HOẶC REJECTED (khi user Reject).

  CONFIRMED -> SUPERSEDED (khi user Replan và Approve một phương án mới thay thế).

- Giao dịch Approve Proposal (ACID Transaction):

  Khi user bấm Approve một proposal: (1) Chuyển proposal CONFIRMED cũ (nếu có) sang SUPERSEDED; (2) Chuyển proposal hiện tại sang CONFIRMED; (3) Cập nhật các task liên quan sang SCHEDULED; (4) Ghi nhận log vào ai_interaction_logs.



--------------------------------------------------------------------------------

7. REST API ENDPOINTS CHUẨN (MVP)

--------------------------------------------------------------------------------

- POST   /api/v1/auth/register, /api/v1/auth/login

- GET    /api/v1/profile/availability

- PUT    /api/v1/profile/availability

- CRUD   /api/v1/tasks, /api/v1/tasks/:id

- CRUD   /api/v1/calendar/events

- POST   /api/v1/ai/analyze-task          (FR-AIP-01: Phân rã task -> JSON Schema)

- POST   /api/v1/schedules/propose        (FR-AIP-02 + FR-SCH-01: AI Planner + Engine Validate)

- POST   /api/v1/schedules/:id/approve    (FR-SCH-02: User phê duyệt kèm chỉnh sửa nếu có)

- POST   /api/v1/blocks/:id/progress      (FR-PRG-01 + FR-PRG-02: Ghi tiến độ & kích hoạt Replan)



--------------------------------------------------------------------------------

8. LỘ TRÌNH THỰC THI HIỆN TẠI (CHỈ LÀM ĐÚNG BƯỚC ĐANG ĐỨNG)

--------------------------------------------------------------------------------

- [ĐÃ XONG] Tuần 1-8: Research Foundation & System Analysis (SRS v1, UML, Sequence, ERD, API Draft).

- [HIỆN TẠI - BƯỚC 1] Tuần 9: Xây dựng prototype độc lập `prototypes/task-analyzer` (TypeScript + Zod + LLM API) để phân rã task thành JSON chuẩn, chống ảo giác (ghi nhận `ambiguities`, `confidence`, `needsClarification`), có timeout/retry/fallback.

- [TIẾP THEO - BƯỚC 2] Tuần 10: Xây dựng prototype `prototypes/ai-planner`.

- [TIẾP THEO - BƯỚC 3] Tuần 11-12: Xây dựng `prototypes/scheduling-engine` & Đánh giá chỉ số.

- [TIẾP THEO - BƯỚC 4] Tuần 13-16: Xây dựng Backend Core (NestJS + PostgreSQL + Prisma).

- [TIẾP THEO - BƯỚC 5] Tuần 17-20: Xây dựng Frontend Web (React/Next.js) & Tích hợp End-to-End.



--------------------------------------------------------------------------------

9. CHỈ THỊ DÀNH RIÊNG CHO OPENCODE KHI SINH CODE

--------------------------------------------------------------------------------

1. Luôn đọc kỹ mục 2 (Phạm vi MVP) và mục 3 (Business Rules) trước khi tạo file.

2. Không tự ý thêm tính năng ngoài MVP hoặc thay đổi kiến trúc phân tách 3 khối (Backend / AI / Scheduling Engine).

3. Mọi output từ LLM đều là dữ liệu chưa đáng tin cậy (untrusted) -> Bắt buộc validate bằng Zod ở runtime và có nhánh xử lý lỗi có cấu trúc.

4. Code TypeScript sạch, rõ ràng, có comment tiếng Việt giải thích logic nghiệp vụ và tuân thủ đúng bước hiện tại trong lộ trình (Mục 8).

```



### Cách dùng tệp này với OpenCode hiệu quả nhất:

1. Bạn lưu nội dung trên thành file `EDUMIND_CONTEXT.txt` (hoặc đặt tên là `AGENTS.md` — chuẩn tệp hướng dẫn tự động của OpenCode) ngay tại thư mục gốc `edumind/`.

2. Mỗi lần yêu cầu OpenCode viết code cho bất kỳ phần nào, bạn chỉ cần gõ ngắn gọn:

   > *"Đọc kỹ file `EDUMIND_CONTEXT.txt` và triển khai đúng Bước 1 (Tuần 9 - `prototypes/task-analyzer`) theo quy tắc trong tài liệu."*

3. Sau khi OpenCode tạo xong code, bạn dán lên đây để tôi và bạn cùng review xem code đã bám sát các quy tắc **BR-01..BR-05** và **NFR-REL-01** chưa nhé!