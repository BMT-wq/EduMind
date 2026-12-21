# 01 — Sitemap & Luồng người dùng (Story 1 Smart Planner)

> Phạm vi: Giai đoạn 1 (Core MVP) — 8 mục Must-have. Không bao gồm Knowledge Hub/RAG/Quiz/Flashcards/Learning Path/Chat UI/kéo-thả nâng cao/tích hợp lịch ngoài.
> Story 2 (Mục 10) **khuyết AC nguyên văn trong bản trích yếu tài liệu gốc hiện có** — không bịa AC. Tài liệu gốc có nhắc Conflict Rescheduling ("tự động tính toán lại... cập nhật timeline mới"), nhưng quyết định **A-05 (100% Draft → Confirm)** của PM được ưu tiên tuyệt đối: chặn auto-apply/thông báo thì quá khứ. Chi tiết tại `06_assumptions_and_open_questions.md` (C-01).

## 1) Sitemap tổng thể (bao quát 8 Must-have)

```mermaid
flowchart TB
  subgraph Public["Khu vực công khai"]
    L[Đăng nhập]
    R[Đăng ký]
    F[Quên/đặt lại mật khẩu - tối giản]
  end

  subgraph App["Ứng dụng (sau đăng nhập)"]
    D[Dashboard hôm nay\n\"Hôm nay tôi nên học gì?\"]
    subgraph Profile["(2) Hồ sơ"]
      P[Hồ sơ & mục tiêu\nmôn học, giờ ngủ, khung giờ ưa thích]
    end
    subgraph Plan["(3)(4)(5)(6) Kế hoạch"]
      T[Quản lý nhiệm vụ]
      C[Lịch tuần\nlịch cố định + phiên học]
      S[Thiết lập lịch cố định\n& khung giờ khóa]
      G[Đề xuất lịch tối ưu\n- bản nháp + so sánh Cũ/Mới]
    end
    subgraph Track["(7)(8) Theo dõi"]
      PR[Tiến độ cơ bản]
      N[Thông báo trong app]
      AL[Nhật ký hoạt động & Hoàn tác]
    end
    ST[Cài đặt tài khoản\nđăng xuất, múi giờ]
  end

  L --> D
  R --> P
  D --> P
  D --> T
  D --> C
  D --> PR
  D --> N
  D --> ST
  T --> G
  S --> G
  C --> G
  G --> C
  G --> AL
  N --> C
```

## 2) Danh sách màn hình (mapping tới 8 Must-have)

| # | Màn hình | Must-have | Mục đích chính |
|---|---|---|---|
| M1 | Đăng nhập / Đăng ký | (1) Auth | Tạo tài khoản, xác thực; phiên đăng nhập an toàn |
| M2 | Onboarding/Hồ sơ cơ bản | (2) | Nhập môn học, mục tiêu, giờ ngủ, khung giờ ưa thích, múi giờ (mặc định `Asia/Ho_Chi_Minh`) |
| M3 | Danh sách nhiệm vụ (CRUD) | (3) | Tạo/sửa/xóa nhiệm vụ: tên, môn, deadline, thời lượng ước tính, ưu tiên, ghi chú |
| M4 | Lịch tuần + Lịch cố định/giờ khóa | (4),(6) | Xem tuần; thêm/sửa sự kiện cố định (lớp, làm thêm) và khung giờ khóa (ngủ, bữa ăn, gia đình) |
| M5 | Tạo đề xuất lịch (kích hoạt) | (5) | Chọn phạm vi (tuần này), bấm "Đề xuất lịch tối ưu", xem tiến trình |
| M6 | Xem trước bản nháp & So sánh Cũ/Mới | (5),(6) | Diff lịch, lý do (Explainability), cảnh báo xung đột/quá tải; Chỉnh sửa nhẹ → Xác nhận/Hủy |
| M7 | Tiến độ cơ bản | (7) | Số nhiệm vụ hoàn thành, giờ đã học, tỉ lệ hoàn thành trong tuần |
| M8 | Thông báo trong app | (8) | Nhắc học sắp tới, thông báo thay đổi lịch đã xác nhận, cảnh báo xung đột |
| M9 | Nhật ký hoạt động & Hoàn tác | (6 - an toàn) | Lịch sử đề xuất/áp dụng; khôi phục phiên bản lịch trước |
| M10 | Cài đặt tài khoản | (1),(2) | Đăng xuất, chỉnh múi giờ, quản lý phiên |

## 3) Luồng điều hướng chính (Mermaid)

```mermaid
flowchart LR
  A[Đăng nhập/Đăng ký] --> B{Có hồ sơ cơ bản?}
  B -- Chưa --> C[Onboarding hồ sơ\nmôn, mục tiêu, giờ ngủ, khung ưa thích]
  B -- Có --> D[Dashboard\n"Hôm nay tôi nên học gì?"]
  C --> D
  D --> P[Hồ sơ]
  D --> ST[Cài đặt tài khoản]
  D --> E[Nhiệm vụ]
  D --> F[Lịch tuần]
  D --> G[Tiến độ]
  D --> H[Thông báo]
  E --> I[Đề xuất lịch tối ưu]
  F --> I
  I --> J[Xem trước bản nháp\nSo sánh Cũ/Mới + Lý do]
  J -- Chỉnh sửa --> J
  J -- Xác nhận áp dụng --> K{Kiểm tra Stale Draft?}
  K -- Không stale --> M[Lưu phiên bản ACTIVE\n+ Activity Log]
  K -- Stale (409) --> N[Giữ lịch mới nhất\n+ yêu cầu tạo lại bản nháp]
  J -- Hủy bỏ --> F
  M --> F
  M --> H
  F --> L[Activity Log & Rollback]
  L -- Hoàn tác --> F
```

## 4) Story 1 — Luồng người dùng chính (Smart Planner)

**User story:** "Là sinh viên, tôi muốn nhập nhiệm vụ học tập (VD: 'Học Lập trình Python – 2 giờ', deadline 3 ngày nữa, ưu tiên cao) cùng lịch cố định (giờ học trên lớp, giờ làm thêm) để hệ thống đề xuất lịch học phù hợp."

**Persona chuẩn kiểm thử:** Quang (21, CNTT, học ~40h/tuần, làm thêm tối/cuối tuần, ca làm hay đổi đột xuất, múi giờ `Asia/Ho_Chi_Minh`).

### 4.1 Luồng từng bước (happy path)

1. **Đăng nhập** → vào Dashboard.
2. **Nhập/kiểm tra hồ sơ tối thiểu:** giờ ngủ (vd 23:00–06:00), khung ưa thích (tối), múi giờ.
3. **Thêm lịch cố định/giờ khóa** (M4): lớp học trên trường, ca làm thêm, bữa trưa/ngủ (trạng thái `FIXED`/`LOCKED`).
4. **Thêm nhiệm vụ** (M3): "Học Lập trình Python", môn Python, **2 giờ**, **deadline 3 ngày nữa**, **ưu tiên cao**.
5. Bấm **"Đề xuất lịch tối ưu"** (M5) → hệ thống chạy kiểm tra ràng buộc + sinh bản nháp.
6. **Xem trước bản nháp** (M6): thấy lịch tuần đề xuất; panel so sánh **Cũ / Mới**; mỗi block có lý do (Explainability).
7. Người dùng **chỉnh sửa nhẹ** (đổi giờ một block trong vùng cho phép) hoặc giữ nguyên.
8. Bấm **"Xác nhận áp dụng"** → hệ thống kiểm tra stale + idempotency, lưu phiên bản mới (`ACTIVE`), ghi Activity Log, gửi thông báo trong app.
9. Nếu cần, vào **Activity Log** bấm **"Khôi phục phiên bản..."** để quay về phiên bản trước (có re-validate).

```mermaid
sequenceDiagram
  autonumber
  actor U as Quang (Sinh viên)
  participant UI as Web UI
  participant API as App API
  participant SE as Scheduling Engine
  participant AI as AI Planner (LLM)

  U->>UI: Nhập task "Học Python 2h, deadline +3 ngày, ưu tiên cao"
  U->>UI: Nhập lịch cố định/giờ khóa
  U->>UI: Bấm "Đề xuất lịch tối ưu"
  UI->>API: POST /planner/draft (không gửi ownerId)
  Note over API: Backend suy ra ownerId từ session/token đã xác thực
  API->>SE: Validate + tìm slot trống (hard constraints)
  SE-->>API: Draft slots + xung đột (nếu có)
  API->>AI: Tóm tắt ngữ cảnh + yêu cầu giải thích/ưu tiên
  AI-->>API: Lý do đề xuất (không ghi DB trực tiếp)
  API-->>UI: Draft + Diff (Cũ/Mới) + Explainability + Warnings + baseVersionId + basePlanningRevision
  UI-->>U: Hiển thị preview (CHƯA lưu ACTIVE)
  alt Người dùng xác nhận (draft còn mới)
    U->>UI: Bấm "Xác nhận áp dụng"
    UI->>API: POST /planner/confirm {draftId, expectedBaseVersionId, expectedPlanningRevision, idempotencyKey}
    API->>API: Kiểm tra Stale Draft + idempotency
    API-->>UI: 200 OK - Lưu/Trả về kết quả ACTIVE + Activity Log + Notification (idempotent)
  else Stale Draft (409)
    U->>UI: Bấm "Xác nhận áp dụng"
    UI->>API: POST /planner/confirm {draftId, expectedBaseVersionId, expectedPlanningRevision, idempotencyKey}
    API-->>UI: 409 STALE_DRAFT - dữ liệu nền/lịch đã đổi, không áp dụng
    UI-->>U: Giữ lịch mới nhất + yêu cầu "Tạo lại bản nháp mới"
  else Hủy/Chỉnh sửa
    U->>UI: Chỉnh sửa hoặc Hủy
    UI-->>U: Giữ nguyên lịch cũ
  end
```

### 4.2 Đối chiếu Acceptance Criteria (Story 1)

| Acceptance Criteria (từ context) | Cách thiết kế đáp ứng | Màn hình/luồng |
|---|---|---|
| Đề xuất lịch tuần cụ thể | Lịch tuần 7 ngày, block học có ngày/giờ bắt đầu-kết thúc, gắn với task | M4, M6 |
| Không trùng lịch cố định/giờ khóa | Scheduling Engine lọc slot bị chiếm bởi `FIXED/LOCKED` trước khi xếp; AI không được ghi đè | M4, M5, M6 |
| Đúng thời lượng và ưu tiên | Tổng phút block = thời lượng task (trừ khi bị cảnh báo thiếu slot); task ưu tiên cao/deadline gần được xếp trước | M3, M6 |
| Chỉnh sửa được đề xuất | Chỉnh nhẹ block trong preview (kéo giờ dạng form chọn giờ ở MVP, không kéo-thả nâng cao) trước khi xác nhận | M6 |

### 4.3 Ràng buộc UX bắt buộc trong luồng

- Không có bước nào tự động lưu bản nháp thành lịch chính thức.
- Nút "Xác nhận áp dụng" chỉ bật khi draft hợp lệ (hoặc người dùng đã chọn phương án xử lý cảnh báo).
- Luôn có "Hủy bỏ" để quay về lịch cũ nguyên vẹn.
- Mọi áp dụng/hoàn tác đều tạo bản ghi Activity Log.
- **Stale Draft Protection:** khi confirm, client gửi `{draftId, expectedBaseVersionId, expectedPlanningRevision, idempotencyKey}`; backend kiểm tra version ACTIVE hiện tại và `planning_state_revision` dữ liệu nền (task/event/profile lập lịch). Nếu lệch (lịch/khóa/ca làm/task đã đổi ở tab khác) trả `409 STALE_DRAFT`, không ghi đè, UI giữ lịch mới nhất và yêu cầu tạo lại bản nháp.
- **Idempotency confirm:** bấm đúp "Xác nhận áp dụng" cùng `draftId/idempotencyKey` chỉ tạo đúng 1 version ACTIVE, 1 Activity Log, 1 Notification; request lặp trả kết quả idempotent.
- **Owner isolation:** mọi API suy ra `ownerId` từ session/token đã xác thực; client không truyền `ownerId`.
