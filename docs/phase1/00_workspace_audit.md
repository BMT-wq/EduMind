# 00 — Workspace Audit (Chỉ đọc)

- **Thời điểm audit:** 2026-12-21 (phiên làm việc hiện tại)
- **Lệnh/kiểm tra đã dùng:** `git status --short --branch`, `git branch --show-current`, liệt kê cây thư mục (depth 3, bỏ `.git/node_modules/dist/build/.next`), đọc `EDUMIND_PROJECT_CONTEXT.md` (phần đầu/cuối).

## 1) Cấu trúc thư mục hiện tại (tối đa 3 cấp, đã lọc)

```
D:\Dự án cá nhân\EduMind\
├── .git\                         (thư mục Git)
└── EDUMIND_PROJECT_CONTEXT.md    (file bối cảnh dự án)
```

Không thấy: `node_modules/`, `dist/`, `build/`, `.next/`, thư mục mã nguồn (`src/`, `app/`, `backend/`, `frontend/`), file cấu hình package (`package.json`, `requirements.txt`, `pyproject.toml`, v.v.).

## 2) Trạng thái Git

- **Có phải Git repo:** Có.
- **Nhánh hiện tại:** `main` (theo dõi `origin/main`).
- **Working tree:** Có các thay đổi xóa (unstaged deletions) so với HEAD — **đây là trạng thái có sẵn trước khi tôi thao tác, tôi không hoàn tác/xóa/sửa gì thêm**:

```
 D .gitignore
 D AGENTS.md
 D README.md
 D edumind/prototypes/task-analyzer/.env.example
 D edumind/prototypes/task-analyzer/analyzer.ts
 D edumind/prototypes/task-analyzer/index.ts
 D edumind/prototypes/task-analyzer/package-lock.json
 D edumind/prototypes/task-analyzer/package.json
 D edumind/prototypes/task-analyzer/prompt.ts
 D edumind/prototypes/task-analyzer/schema.ts
 D edumind/prototypes/task-analyzer/tsconfig.json
?? EDUMIND_PROJECT_CONTEXT.md
```

*(Ghi nhận trung thực: các file trên từng tồn tại trong lịch sử Git nhưng hiện không có trong working directory; riêng `EDUMIND_PROJECT_CONTEXT.md` là file untracked đang có.)*

## 3) Tài liệu/mã nguồn đọc được

- `EDUMIND_PROJECT_CONTEXT.md` (có): mô tả bối cảnh EduMind, phạm vi MVP (MoSCoW), 5 phân hệ, nguyên tắc AI safety, ràng buộc scheduling, roadmap, các điểm chờ PM chốt (Q1–Q7). Đây là nguồn ngữ cảnh chính cho gói 1.0.
- Không có `README.md`, `AGENTS.md`, `package.json` hay mã nguồn trong working directory hiện tại.

## 4) Kết luận

**`GREENFIELD` (cho mục tiêu triển khai MVP).**

- Không có code production/backend/frontend đang chạy trong workspace hiện tại.
- Không có stack/framework được cài đặt trong working tree.
- Có lịch sử Git và một tài liệu bối cảnh (`EDUMIND_PROJECT_CONTEXT.md`) để neo phạm vi thiết kế.
- Vì workspace đang ở trạng thái greenfield và `AGENTS.md` đang **không tồn tại** ở thư mục gốc, tôi sẽ tạo mới `AGENTS.md` theo yêu cầu Gói 1.0 (không ghi đè file nào đang tồn tại).

## 5) Đề xuất cập nhật AGENTS.md (nếu sau này khôi phục file cũ)

- Không áp dụng (đã tạo mới vì file chưa tồn tại). Nếu PM khôi phục `AGENTS.md` từ lịch sử Git, cần đối chiếu với bản mới tạo để giữ đúng quy tắc: "chưa có lệnh triển khai thì không viết code", "Draft Mode 100%", "ownerId = userId", "tách AI Planner / Scheduling Engine".
