# 02 — Mô hình dữ liệu khái niệm & Kiến trúc (Modular Monolith)

> Mức độ: thiết kế khái niệm (chưa chốt công nghệ/DB cụ thể). Không có code production, không có migration.

## 1) Kiến trúc Modular Monolith & ranh giới module

```mermaid
flowchart TB
  UI[Web Responsive UI] --> API[App API / BFF Layer]

  subgraph Core["Modular Monolith (1 deployable)"]
    AUTH[Auth Module]
    PROF[UserProfile Module]
    TASK[Tasks Module]
    CAL[Calendar Module\nFixed/Locked Slots]
    PLAN[SmartPlanner Orchestrator]
    ENG[Scheduling Engine\n(rule-based, deterministic)]
    PROG[Progress Module]
    NOTI[Notification Module]
    LOG[ActivityLog & Versioning]
  end

  subgraph External["External (qua port/interface)"]
    LLM[LLM Provider\n(optional)]
    MAIL[Email/Push Provider\n(tương lai)]
  end

  API --> AUTH
  API --> PROF
  API --> TASK
  API --> CAL
  API --> PLAN
  API --> PROG
  API --> NOTI
  API --> LOG

  PLAN --> TASK
  PLAN --> CAL
  PLAN --> ENG
  PLAN -->|port: ExplanationPort| LLM
  PLAN --> LOG
  PLAN --> NOTI
  NOTI -->|port: DeliveryPort| MAIL
```

### Nguyên tắc ranh giới

- **AI Planner (trong SmartPlanner Orchestrator):** nhận dữ liệu đã chuẩn hóa, phân tích ưu tiên/ngữ cảnh, sinh *giải thích* và *gợi ý thứ tự*; **không** ghi trực tiếp vào bảng lịch chính.
- **Scheduling Engine:** code thuần (deterministic/heuristic) kiểm tra hard/soft constraints, tìm slot trống, sinh `DraftSchedule`. Không phụ thuộc LLM.
- **Module giao tiếp qua interface/port** (không gọi thẳng SDK/provider trong domain logic).
- Một DB logic (có thể 1 schema) nhưng **bảng đều có `ownerId`**; module không được đọc chéo dữ liệu không thuộc owner.

## 2) Ports / Interfaces chính (mức thiết kế)

| Port | Bên gọi | Bên thực thi | Mục đích |
|---|---|---|---|
| `IAuthService` | API | Auth | register/login/refresh/logout, hash password, kiểm tra session |
| `IUserProfileRepo` | Profile/Planner | DB | CRUD hồ sơ, timezone, sleep/preference, cài đặt planner |
| `ITaskRepo` | Tasks/Planner/Progress | DB | CRUD task, lọc theo ownerId, trạng thái |
| `ICalendarRepo` | Calendar/Planner | DB | CRUD fixed/locked/study blocks, truy vấn theo khoảng thời gian |
| `ISchedulingEngine` | Planner | Scheduling Engine | `generateDraft(input, constraints) -> DraftPlan + warnings + conflicts` |
| `IExplanationPort` | Planner | LLM Adapter (optional) | sinh giải thích tiếng Việt từ kết quả engine; timeout/fail -> fallback template |
| `IScheduleVersionRepo` | Planner/Log | DB | lưu draft/active version, optimistic concurrency, idempotency, rollback pointer |
| `IActivityLogRepo` | Planner/Tasks/Calendar | DB | ghi sự kiện ai/lúc nào/làm gì/trước-sau (append-only) |
| `INotificationPort` | Planner/Reminder job | In-app store / provider | tạo thông báo nhắc học/thay đổi lịch |

Ghi chú: `IExplanationPort` là điểm cô lập AI provider. Nếu LLM lỗi/timeout, hệ thống dùng giải thích mẫu từ rule engine (không chặn tạo draft).

## 3) Conceptual Data Model (ERD)

```mermaid
erDiagram
  USER ||--|| USER_PROFILE : has
  USER ||--o{ TASK : owns
  USER ||--o{ CALENDAR_EVENT : owns
  USER ||--o{ SCHEDULE_VERSION : owns
  USER ||--o{ SCHEDULE_BLOCK : owns
  USER ||--o{ NOTIFICATION : owns
  USER ||--o{ ACTIVITY_LOG : owns
  USER ||--o{ REFRESH_SESSION : has
  TASK ||--o{ SCHEDULE_BLOCK : scheduled_as
  SCHEDULE_VERSION ||--o{ SCHEDULE_BLOCK : contains
  CALENDAR_EVENT ||--o{ CALENDAR_EVENT : recurrence_exception

  USER {
    uuid id PK
    string email UK
    string password_hash
    string status
    datetime created_at
    datetime updated_at
  }

  USER_PROFILE {
    uuid id PK
    uuid owner_id FK
    string display_name
    string timezone
    time sleep_start
    time sleep_end
    json preferred_study_windows
    json subjects
    string goals
    int default_buffer_minutes
    int max_continuous_study_minutes
    int break_minutes
    int min_chunk_minutes
    int max_task_minutes
    int daily_load_warning_hours
    int daily_load_strong_warning_hours
    int planning_state_revision
    datetime created_at
    datetime updated_at
  }

  TASK {
    uuid id PK
    uuid owner_id FK
    string title
    string subject
    datetime deadline_at
    int estimated_minutes
    string priority
    string status
    string source
    datetime completed_at
    int actual_minutes
    datetime created_at
    datetime updated_at
  }

  CALENDAR_EVENT {
    uuid id PK
    uuid owner_id FK
    uuid recurrence_parent_id FK
    datetime original_start_at
    boolean is_exception_cancelled
    string title
    string type
    boolean is_locked
    int buffer_override_minutes
    datetime start_at
    datetime end_at
    string recurrence_rule
    string status
    datetime created_at
    datetime updated_at
  }

  SCHEDULE_VERSION {
    uuid id PK
    uuid owner_id FK
    int version_number
    string kind
    string status
    uuid based_on_version_id
    uuid restored_from_version_id
    int base_planning_revision
    string idempotency_key
    string trigger
    json warnings
    json conflicts
    json acknowledged_warnings
    datetime confirmed_at
    datetime created_at
    datetime updated_at
  }

  SCHEDULE_BLOCK {
    uuid id PK
    uuid owner_id FK
    uuid version_id FK
    uuid task_id FK
    datetime start_at
    datetime end_at
    string block_status
    string origin
    boolean is_manually_edited
    string reason_text
    datetime created_at
    datetime updated_at
  }

  NOTIFICATION {
    uuid id PK
    uuid owner_id FK
    string type
    string title
    string body
    datetime scheduled_at
    datetime read_at
    string status
    datetime created_at
    datetime updated_at
  }

  ACTIVITY_LOG {
    uuid id PK
    uuid owner_id FK
    string actor_type
    string action
    string entity_type
    uuid entity_id
    json before_data
    json after_data
    string reason
    datetime created_at
  }

  REFRESH_SESSION {
    uuid id PK
    uuid owner_id FK
    string token_hash
    datetime expires_at
    datetime revoked_at
    datetime created_at
  }
```

## 4) Trường chính & quy ước

### Quy ước chung (bắt buộc)
- Mọi bảng dữ liệu cá nhân có: `ownerId` (= `userId`), `createdAt`, `updatedAt`.
- Khóa chính UUID. Thời gian lưu UTC; hiển thị theo `user_profile.timezone` (mặc định `Asia/Ho_Chi_Minh`).
- **Ranh giới ngày:** mốc `00:00` theo `user_profile.timezone`; block học băng qua nửa đêm được tách theo ngày khi tính tải ngày/tiến độ (chi tiết `03` mục 5).
- Không xóa cứng dữ liệu nhạy cảm ở MVP trừ cần thiết; ưu tiên trạng thái.
- **Owner isolation:** mọi truy vấn đọc/ghi đều lọc `owner_id = currentUserId` lấy từ session/token đã xác thực. Client không được truyền `ownerId` để quyết định quyền truy cập.
- **Ràng buộc DB duy nhất (TC-12/TC-21):** unique `(owner_id, recurrence_parent_id, original_start_at)` cho ngoại lệ lặp tuần; unique `(owner_id, idempotency_key)` cho confirm. Confirm gồm kiểm tra `status='DRAFT'` + Stale Check + ghi version trong **1 DB transaction atomic**.
- **Cập nhật revision (TC-22):** mọi CRUD `TASK`/`CALENDAR_EVENT`/cài đặt lập lịch/`timezone` đều tăng `planning_state_revision`. `sleep_start/end` (kiểu `time`) luôn diễn giải theo `user_profile.timezone`.

### Enum đề xuất (khái niệm)

- `TASK.status`: `TODO | IN_PROGRESS | DONE | ARCHIVED`.
- `TASK.priority`: `LOW | MEDIUM | HIGH`.
- `TASK.source`: `MANUAL` (MVP). (Mở rộng sau: import/API — ngoài GĐ1.)
- `CALENDAR_EVENT.type`: `CLASS | WORK | PERSONAL_FIXED | SLEEP | MEAL | OTHER_LOCKED`.
- `CALENDAR_EVENT.status`: `FIXED | LOCKED | ARCHIVED`.
  - **`FIXED`**: lịch cố định bên ngoài (lớp, ca làm, lịch cá nhân cố định) — hệ thống không được xếp đè.
  - **`LOCKED`**: khung giờ khóa bảo vệ cá nhân (ngủ, bữa trưa, gia đình) — hệ thống không được xếp đè.
  - **`ARCHIVED`**: sự kiện không còn hiệu lực; **không còn chặn slot** dù `is_locked` trước đó là `true`.
  - Quy ước nhất quán: event đang hiệu lực có `status` là `FIXED` hoặc `LOCKED` và `is_locked=true`; khi archive đặt `status=ARCHIVED` (và không coi là vùng cấm).
- `SCHEDULE_BLOCK.block_status`: `DRAFT | ACTIVE | COMPLETED | MISSED | ARCHIVED`.
- `SCHEDULE_BLOCK.origin`: `ENGINE | USER_MANUAL`.
- `SCHEDULE_VERSION.kind`: `DRAFT | ACTIVE_SNAPSHOT` (khái niệm); `SCHEDULE_VERSION.status`: `DRAFT | ACTIVE | ARCHIVED | STALE | CONFLICT`.
- `ACTIVITY_LOG.actor_type`: `USER | SYSTEM | AI_PLANNER`.

### Ghi chú thực thể

- **USER_PROFILE (cấu hình planner):** `default_buffer_minutes` (mặc định 15, chuẩn tạm Gate 2), `max_continuous_study_minutes` (90), `break_minutes` (10), `min_chunk_minutes` (30), `max_task_minutes` (2400 = 40h, chuẩn tạm Gate 2 — ngưỡng trần hợp lệ cho 1 task), `daily_load_warning_hours` (8), `daily_load_strong_warning_hours` (10). `planning_state_revision` (int, tăng dần) được tăng mỗi khi dữ liệu nền lập lịch thay đổi (`CALENDAR_EVENT`, `TASK`, hoặc cấu hình planner/profile liên quan) để hỗ trợ phát hiện Stale Draft.
- **CALENDAR_EVENT:** sự kiện cố định/khung giờ khóa do người dùng khai báo. `buffer_override_minutes` (nullable) cho phép ghi đè buffer theo ngữ cảnh (vd đi học xa 30–45p, ở nhà 5–10p); nếu null dùng `default_buffer_minutes`. `recurrence_rule` dùng cho lặp tuần.
  - **Ngoại lệ lặp tuần (R16/TC-12):** `recurrence_parent_id` (nullable) trỏ tới event chuỗi gốc; `original_start_at` (nullable) xác định đúng lần xuất hiện bị sửa/hủy; `is_exception_cancelled` (boolean, mặc định false) đánh dấu buổi lẻ bị hủy. Khi sửa 1 buổi lẻ, tạo event ngoại lệ có `recurrence_parent_id + original_start_at`; khi sửa toàn bộ chuỗi, cập nhật chuỗi gốc.
- **TASK:** `estimated_minutes` là **số nguyên dương tính theo phút** (parse strict `1..2400`), không nhận số thập phân/âm/chuỗi (không dùng `parseInt("1.5")` hay `parseInt("12abc")`). Giá trị > `max_task_minutes` (chuẩn tạm Gate 2: 2400p = 40h) bị **chặn cứng ở form validation** kèm gợi ý chia nhỏ thành nhiều nhiệm vụ con (TC-07). `completed_at` và `actual_minutes` phục vụ tiến độ cơ bản (Must-have 7). "Tổng thời gian đã học" (chuẩn tạm Gate 2) = tổng `actual_minutes` của task DONE trong tuần; hoặc tổng phút block COMPLETED nếu có tracking block ở bước triển khai (PM chốt công thức cuối).
- **SCHEDULE_VERSION:** ảnh chụp lịch dùng cho Preview Diff, Confirm, Rollback. `version_number` tăng dần theo owner. `based_on_version_id` cho biết draft sinh từ version ACTIVE nào. `base_planning_revision` lưu giá trị `planning_state_revision` tại thời điểm sinh draft để kiểm tra stale dữ liệu nền. `idempotency_key` (unique nullable theo owner/ngữ cảnh confirm) chống bấm đúp confirm. `restored_from_version_id` (UUID nullable) lưu phiên bản đích khi version này được tạo bởi rollback (`trigger = ROLLBACK`); UI hiển thị nhãn **"Khôi phục từ #..."**. `conflicts` lưu task chưa xếp được; `acknowledged_warnings` lưu cảnh báo user đã xác nhận; `confirmed_at` ghi thời điểm áp dụng. Rollback luôn **chọn đích cụ thể**, không phải nút "hoàn tác" mù tuần tự.
- **SCHEDULE_BLOCK:** block học do engine sinh hoặc user chỉnh trong draft. `origin`/`is_manually_edited` phân biệt block engine vs chỉnh tay. `task_id` nullable chỉ khi block là hệ thống sinh cho mục đích đặc biệt (MVP nên luôn gắn task).
- **ACTIVITY_LOG:** chỉ append (không sửa lịch sử).

## 5) Bảo mật & quyền riêng tư (thiết kế)

- **Cô lập dữ liệu:** mọi query đọc/ghi có điều kiện `ownerId = currentUserId` lấy từ session đã xác thực; không nhận ownerId từ client làm quyền truy cập.
- **Private-by-default:** không có chia sẻ công khai ở GĐ1.
- **Auth:** mật khẩu băm một chiều (thuật toán cụ thể chọn ở bước triển khai), token/session có hạn; refresh token lưu hash.
- **Truyền/lưu:** HTTPS bắt buộc; mã hóa lưu trữ ở tầng hạ tầng/DB (khi triển khai). Không log dữ liệu nhạy cảm.
- **Secret:** không hardcode API key; không tạo `.env` trong gói này.
- **Phân quyền AI Agent:** AI Planner chỉ nhận input đã lọc theo ownerId và chỉ trả về *đề xuất/giải thích*. Quyền ghi DB lịch chính chỉ thuộc backend sau bước Confirm của user.
- **Stale Draft Protection:** khi confirm, backend kiểm tra `draftId` thuộc owner, `expectedBaseVersionId/version_number` khớp version ACTIVE hiện tại, và `expectedPlanningRevision` (hoặc expected input hash) khớp `planning_state_revision` hiện tại. Nếu lệch bất kỳ điều kiện nào => trả `409 STALE_DRAFT`, không ghi đè.
- **Idempotency confirm:** request `POST /planner/confirm` mang `idempotencyKey` (hoặc dùng `draftId` + trạng thái đích) để chống bấm đúp; chỉ tạo đúng 1 version ACTIVE / 1 activity log / 1 notification.
- **IDOR gián tiếp (TC-15):** kiểm tra `owner_id = currentUserId` trên **mọi ID tham chiếu** (`draftId`, `versionId`, `task_id`, `recurrence_parent_id`, `notification_id`); ưu tiên trả **`404 Not Found`** (không `403`) để chống dò ID tồn tại.
- **Auth hardening (TC-16):** trả **`401 Unauthorized`** cho token thiếu/hết hạn/giả; băm mật khẩu bằng **Argon2id hoặc bcrypt**; nếu dùng cookie thì bắt buộc `HttpOnly`, `Secure`, `SameSite` + chống CSRF.
- **Prompt injection & XSS (TC-17):** tách rõ message `system`/`user` khi gọi LLM; validate schema + độ dài chuỗi trả về từ `IExplanationPort`; escape output khi render `title`/`reason_text`.
- **LLM Abort & Quota (TC-13):** nút `[Hủy chờ]` dùng `AbortController` để hủy xử lý hiển thị, response muộn không được ghi đè UI (kiểm tra request còn hiện tại trước khi render). Quota 20 lần/user/ngày tính theo request draft hợp lệ đã qua validate (kể cả LLM timeout/lỗi); request hủy trước khi gửi hoặc bị debounce chặn không tính.
- **Auditability:** mọi hành động nhạy cảm (áp dụng lịch, rollback, đổi giờ khóa, xóa task) ghi `ACTIVITY_LOG`.

## 6) Tối ưu chi phí AI

- **Rule-based trước, LLM sau:** kiểm tra slot trống, xung đột, buffer, sleep, deadline, tổng giờ/ngày bằng code thường (Scheduling Engine). Không gọi LLM cho bước này.
- **LLM chỉ dùng khi cần:** (a) diễn giải lý do thay đổi bằng ngôn ngữ tự nhiên; (b) gợi ý ưu tiên khi input mơ hồ. Input gửi LLM là bản tóm tắt tối thiểu (không gửi PII không cần thiết).
- **Fallback không LLM:** nếu LLM timeout/lỗi, vẫn trả draft + lý do mẫu sinh từ rule ("Đặt trước vì deadline gần và không trùng lịch cố định").
- **Timeout/retry (chuẩn tạm Gate 2):** timeout gọi LLM < 10 giây; retry tối đa 1 lần; sau đó fallback rule-based.
- **Giới hạn tần suất (chuẩn tạm Gate 2):** debounce UI + rate limit API cho "Đề xuất lịch tối ưu" (tối đa 20 lần/user/ngày). Mục tiêu SLA API thường < 2 giây, tạo draft vài giây.
- **Cache/giới hạn:** cùng input hash trong phiên ngắn có thể tái dùng giải thích (thiết kế, chưa triển khai).
- **Không gọi LLM khi không có thay đổi:** nếu engine không sinh được draft mới, trả lỗi/cảnh báo nghiệp vụ, không gọi LLM.
