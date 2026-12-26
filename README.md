# EduMind

> **"Hôm nay tôi nên học gì?"** — AI-Powered Personal Learning Ecosystem cho sinh viên đại học/cao đẳng.

[![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=nextdotjs)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Prisma](https://img.shields.io/badge/Prisma-6-2D3748?logo=prisma)](https://www.prisma.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Vitest](https://img.shields.io/badge/Vitest-tested-6E9F18?logo=vitest&logoColor=white)](https://vitest.dev/)
[![Status](https://img.shields.io/badge/Sprint%201-complete-brightgreen)](#-trạng-thái-dự-án)

---

## Vì sao có EduMind?

Sinh viên không thiếu việc cần làm — họ thiếu **thứ tự và thời điểm học hợp lý**. Lịch học, ca làm thêm, giờ ngủ, deadline dồn dập: một công cụ todo-list thông thường không trả lời được câu hỏi thực sự quan trọng:

> **"Hôm nay tôi nên học gì?"**

EduMind biến danh sách nhiệm vụ rời rạc thành một **lịch học khả thi**, tôn trọng lịch cố định, giờ ngủ, năng lượng học tập và quyền quyết định của người dùng.

---

## Điểm nổi bật (dành cho reviewer / nhà tuyển dụng)

| | Điểm đáng chú ý |
|---|---|
| 🧠 **Tách biệt AI Planner & Scheduling Engine** | Phần AI chỉ *giải thích/gợi ý*; phần xếp lịch là **thuật toán xác định (deterministic)** — không phụ thuộc LLM, dễ kiểm thử, không bịa lịch. |
| 🛡️ **Human-in-the-loop 100%** | Mọi đề xuất lịch là **bản nháp** → xem diff Cũ/Mới → xác nhận → mới lưu. Không auto-apply, không ghi đè giờ khóa, không tự xóa nhiệm vụ. |
| 🧪 **Spec-driven, test-first** | 6 tài liệu đặc tả (`docs/phase1/pack-1-0`) hoàn thiện trước khi viết code, có ma trận trạng thái UI, giả định kiểm thử và bộ test Vitest bám sát đặc tả. |
| ⚙️ **Scheduling Engine thuần TS** | 0 dependency DB/HTTP/LLM. Xử lý buffer 15 phút, học liên tục tối đa 90 phút, nghỉ 10 phút, chia chunk tối thiểu 30 phút, cân bằng phần lẻ (balanced split), sự kiện qua đêm `+1 ngày`. |
| 🔐 **Bảo mật từ ngày đầu** | Session DB-backed lưu hash token, mật khẩu băm bcrypt, cô lập dữ liệu theo `ownerId`, chống IDOR trả `404`, CSRF Origin check, reset password không lộ token qua API. |
| 🏗️ **Modular Monolith** | Kiến trúc rõ ràng, không microservices — phù hợp MVP nhưng sẵn sàng mở rộng qua port/interface. |
| ⏱️ **Time-zone đúng chuẩn** | Lưu UTC, hiển thị theo `Asia/Ho_Chi_Minh`; ranh giới ngày theo `00:00` local; block băng qua nửa đêm được tách theo ngày. |

---

## Demo luồng nghiệp vụ

```text
Nhập nhiệm vụ + lịch cố định/giờ khóa
        │
        ▼
Scheduling Engine (thuần, xác định)
  • Không đè FIXED/LOCKED      • Buffer chuyển tiếp 15 phút
  • Tôn trọng deadline          • Học liên tục ≤ 90p, nghỉ 10p
  • Chunk tối thiểu 30p         • Không xếp vào khung ngủ
        │
        ▼
DraftSchedule + Diff Cũ/Mới + Lý do + Cảnh báo/Conflict
        │
        ▼
Người dùng xem trước → Xác nhận → Lưu version ACTIVE
        │
        ├── Activity Log (append-only)
        └── Rollback tới phiên bản đích cụ thể
```

> Giai đoạn 1 (Sprint 1) đã hoàn thành **nền tảng**: Auth, Hồ sơ/Cài đặt, Nhiệm vụ, Lịch cố định & khung giờ khóa, Scheduling Engine thuần + test. Phần **Planner Draft/Confirm UI & Rollback** thuộc Sprint 2.

---

## Tính năng đã có (Sprint 1)

- ✅ **Xác thực**: đăng ký, đăng nhập, đăng xuất, session DB-backed, quên/đặt lại mật khẩu qua `MailPort` (dev-log, không trả token trong response).
- ✅ **Hồ sơ & cài đặt lập lịch**: múi giờ, giờ ngủ, buffer, giới hạn học liên tục, chunk tối thiểu, ngưỡng cảnh báo tải ngày, revision tự động tăng khi dữ liệu nền thay đổi.
- ✅ **Quản lý nhiệm vụ**: CRUD, ưu tiên, deadline, thời lượng strict `1..2400` phút, đánh dấu hoàn thành, lưu trữ mềm, thống kê giờ học trong tuần (A-14).
- ✅ **Lịch cố định / khung giờ khóa**: CRUD, lặp lại hàng tuần, ngoại lệ theo từng buổi (unique constraint), sự kiện qua đêm tự hiểu `+1 ngày`, chống trùng lịch, `buffer_override_minutes`.
- ✅ **Scheduling Engine thuần**: xếp lịch theo ưu tiên → deadline, tránh FIXED/LOCKED + buffer, chống vượt 90 phút liên tục, balanced split, cảnh báo tải ngày > 8h / > 10h, cảnh báo ngủ < 6h, báo conflict phần chưa xếp được.
- ✅ **UI responsive cơ bản**: màn hình đăng nhập/đăng ký/quên mật khẩu, dashboard nhập nhiệm vụ, lịch cố định, xem lịch tuần, cài đặt.
- ✅ **Sẵn sàng Sprint 2**: port/interface `IExplanationPort`, `IScheduleVersionRepo`, `IActivityLogRepo`, `INotificationPort` + schema đầy đủ cho version, block, notification, activity log.

**Chưa làm (đúng phạm vi Sprint 1):** `POST /planner/draft`, `POST /planner/confirm`, màn hình Preview Diff/Rollback, LLM thật, reminder job.

---

## Kiến trúc

```text
┌─────────────────────────── Next.js App Router ───────────────────────────┐
│  UI (React + Tailwind)                    Route Handlers (/api/*)        │
└───────────────────────────────────┬──────────────────────────────────────┘
                                    │
┌──────────────────────── Modular Monolith (1 deployable) ─────────────────┐
│  auth/        → session DB-backed, bcrypt, MailPort (dev-log)            │
│  profile/     → hồ sơ, cài đặt, planning_state_revision                 │
│  tasks/       → CRUD + strict validation + tiến độ tuần (A-14)           │
│  calendar/    → CRUD + recurrence expansion + exceptions + overnight     │
│  scheduling-engine/ → PURE TS: KHÔNG Prisma, KHÔNG fetch, KHÔNG LLM      │
│  planner/     → interfaces only (Sprint 2)                               │
│  shared/      → db, time, validation, errors, security                   │
└──────────────────────────────────┬───────────────────────────────────────┘
                                   │
                        PostgreSQL 16 (Prisma ORM)
```

### Cấu trúc thư mục

```text
docs/phase1/
  pack-1-0/                    # 6 tài liệu đặc tả (sitemap, data model, engine, wireframe, state matrix, assumptions)
prisma/schema.prisma           # 9 thực thể + PasswordResetToken + unique constraints
src/
  app/                         # pages + API route handlers
  components/                  # auth forms, workspace UI
  modules/
    auth/                      # IAuthService, session, password, MailPort
    profile/                   # hồ sơ + revision helper
    tasks/                     # repo/service + validation
    calendar/                  # recurrence, validation, service
    scheduling-engine/         # PURE deterministic engine
    planner/                   # ports/interfaces cho Sprint 2
  shared/                      # db, time, validation, errors, security
tests/
  scheduling-engine/           # unit tests thuần
  validation/                  # validation + timezone + recurrence
  integration/                 # auth guard, DB integration (gated by DATABASE_URL)
```

---

## Công nghệ sử dụng

| Nhóm | Công nghệ |
|---|---|
| Framework | Next.js 15 (App Router), React 19, TypeScript `strict` |
| Styling | Tailwind CSS |
| Database & ORM | PostgreSQL 16 (Docker Compose), Prisma 6 |
| Validation | Zod |
| Thời gian / múi giờ | `date-fns`, `@date-fns/tz` |
| Auth | Session DB-backed, `bcryptjs` (12 rounds), cookie `HttpOnly`/`Secure`/`SameSite` |
| Testing | Vitest |
| Hạ tầng local | Docker Compose |

---

## Chạy thử local

**Yêu cầu:** Node.js ≥ 20, Docker Desktop (hoặc PostgreSQL 16 chạy sẵn).

```bash
# 1. Cài dependency
npm install

# 2. Khởi động PostgreSQL local
docker compose up -d

# 3. Tạo file môi trường (chỉ placeholder local, KHÔNG commit .env)
cp .env.example .env
# Windows PowerShell: Copy-Item .env.example .env

# 4. Sinh Prisma Client + chạy migration
npx prisma generate
npx prisma migrate dev --name init

# 5. Chạy dev server
npm run dev
# Mở http://localhost:3000
```

> Trên Windows nếu PowerShell chặn `npm.ps1`, dùng `npm.cmd` (vd `npm.cmd run dev`).

### Biến môi trường

| Biến | Mô tả | Ví dụ local |
|---|---|---|
| `DATABASE_URL` | Chuỗi kết nối PostgreSQL | `postgresql://edumind:edumind@localhost:5432/edumind?schema=public` |
| `NODE_ENV` | Môi trường chạy | `development` |
| `TRUST_PROXY` | Chỉ đặt `"true"` sau đúng một reverse proxy ghi IP peer vào cuối `X-Forwarded-For`; xem [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | bỏ trống (local) |

Không có API key/secret thật trong repo. Giai đoạn 1 không tích hợp LLM.

---

## Kiểm thử

```bash
npm test              # chạy toàn bộ Vitest
npm run test:watch    # chế độ watch
npx tsc --noEmit      # type-check strict
npm run build         # production build
```

> **Lưu ý build production:** không export toàn bộ `.env` (có `NODE_ENV="development"`) vào shell trước khi chạy build, vì Next.js sẽ dùng nhầm môi trường dev và lỗi prerender `/500`. Chạy trong shell sạch chỉ có `DATABASE_URL`, hoặc đặt tạm `NODE_ENV=production` cho lệnh build:
>
> ```bash
> NODE_ENV=production npm run build
> # PowerShell: $env:NODE_ENV = "production"; npm.cmd run build
> ```

**Kết quả hiện tại:** `30 passed` (engine, validation, timezone, recurrence, auth guard, isolation) · `8 skipped` (integration cần `DATABASE_URL`).

Bộ test bao phủ các mã kiểm thử chính:

| Nhóm | Nội dung |
|---|---|
| `TC-01 → TC-04` | Không đè lịch cố định, thứ tự ưu tiên/deadline, bất biến buffer 15p, giới hạn học liên tục 90p + nghỉ 10p |
| `TC-05 → TC-07` | Deadline quá khứ bị chặn, deadline sát giờ vẫn hợp lệ (engine báo conflict), thời lượng strict `1..2400` |
| `TC-08 → TC-11` | Không xếp vào khung ngủ, cảnh báo tải ngày 8h/10h, cảnh báo ngủ < 6h, sự kiện qua đêm `+1 ngày` |
| `TC-12`, `TC-15`, `TC-16`, `TC-18`, `TC-20 → TC-22` | Ngoại lệ lặp tuần unique, IDOR trả `404`, auth `401`, buffer override, balanced split, revision bump |
| Guardrails | Engine không import Prisma/fetch/LLM SDK; planner ports chỉ là interface |

> Test tích hợp DB (`tests/integration/core.test.ts`) tự động skip khi chưa có `DATABASE_URL`; chạy `npm test` sau khi dựng Postgres để kiểm chứng đầy đủ.

---

## Tài liệu đặc tả

Toàn bộ quyết định thiết kế nằm trong [`docs/phase1/pack-1-0/`](docs/phase1/pack-1-0):

| File | Nội dung |
|---|---|
| `01_sitemap_and_flows.md` | Sitemap & luồng người dùng |
| `02_data_model_and_architecture.md` | ERD, ports/interfaces, bảo mật, ràng buộc DB |
| `03_scheduling_engine_spec.md` | Thuật toán xếp lịch, hard/soft constraints, xử lý stale/rollback |
| `04_story1_wireframes.md` | Wireframe desktop/mobile + hành vi component |
| `05_state_matrix.md` | Ma trận trạng thái UI & thông điệp tiếng Việt |
| `06_assumptions_and_open_questions.md` | Giả định kiểm thử (A-01→A-19) & câu hỏi mở |

---

## Nguyên tắc thiết kế

1. **Con người quyết định cuối cùng** — AI đề xuất, Engine kiểm tra, người dùng xác nhận.
2. **Không âm thầm phá lịch** — không ghi đè giờ khóa, không tự xóa nhiệm vụ, không đẩy bài vào giờ ngủ.
3. **Minh bạch** — mọi thay đổi có lý do (Explainability), Activity Log append-only và khả năng Rollback.
4. **An toàn dữ liệu** — private-by-default, cô lập theo `ownerId`, không lộ ID tồn tại (IDOR → 404).
5. **Đúng đặc tả trước, tối ưu sau** — MVP đơn giản, dễ kiểm thử, không over-engineering.

---

## Lộ trình

- [x] **Sprint 1** — Nền tảng: Auth, Hồ sơ, CRUD Nhiệm vụ & Lịch cố định, Scheduling Engine thuần, test.
- [ ] **Sprint 2** — Planner Draft → Preview Diff (Cũ/Mới) → Confirm (stale check + idempotency) → Activity Log → Rollback; `IExplanationPort` với fallback rule-based; thông báo nhắc học.
- [ ] **Sau GĐ1** — Knowledge Hub/RAG, Quiz, Flashcards, Learning Path (nằm ngoài phạm vi MVP).

---

## Tác giả

**BMT-wq** — Sinh viên CNTT, xây dựng EduMind theo hướng spec-driven, test-first và human-in-the-loop.

> Nếu bạn là nhà tuyển dụng: phần thú vị nhất nên xem là `src/modules/scheduling-engine/engine.ts` (thuật toán thuần, có test cho mọi edge case) và bộ đặc tả trong `docs/phase1/pack-1-0/`.
