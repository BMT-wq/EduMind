# 🧠 EduMind — AI-Assisted Study Planner & Deterministic Schedule Optimizer

> **Hệ thống lập kế hoạch học tập cá nhân hóa kết hợp LLM (hiểu ngữ cảnh & phân rã nhiệm vụ) với Bộ kiểm định ràng buộc xác định (Deterministic Scheduling Engine) và cơ chế kiểm soát Human-in-the-loop.**

![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)
![NestJS](https://img.shields.io/badge/Backend-NestJS-E0234E?style=flat-square&logo=nestjs&logoColor=white)
![Next.js](https://img.shields.io/badge/Frontend-Next.js-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Prisma](https://img.shields.io/badge/ORM-Prisma-2D3748?style=flat-square&logo=prisma&logoColor=white)
![Zod](https://img.shields.io/badge/Validation-Zod-3E67B1?style=flat-square)

---

## 📌 1. Bài toán & Giải pháp (Problem & Solution)

### Vấn đề thực tế
Sinh viên đại học thường đối mặt với thiên kiến **Planning Fallacy** (đánh giá thấp thời gian thực tế cần thiết cho bài tập lớn/đồ án), chồng chéo lịch cố định (lịch học, lịch thi, làm thêm) và hiệu ứng "vỡ kế hoạch dây chuyền" khi trễ một mốc tiến độ. Trong khi đó, các ứng dụng tích hợp AI thuần túy thường hoạt động như một "hộp đen": tự ý xếp trùng lịch, bịa đặt thời lượng hoặc ghi đè dữ liệu người dùng mà không có bước kiểm định logic.

### Cách tiếp cận của EduMind
EduMind giải quyết bài toán bằng nguyên tắc **Tách bạch trách nhiệm (Separation of Concerns)** thành 3 tầng xử lý độc lập:
1. **AI chỉ đóng vai trò đề xuất mềm dẻo:** Phân rã mô tả bài tập mơ hồ thành các bước nhỏ có cấu trúc và gợi ý thứ tự ưu tiên kèm lý do giải thích.
2. **Deterministic Scheduling Engine kiểm soát ràng buộc cứng:** Thuật toán xác định chạy độc lập với AI, đảm bảo 0% lịch trình xuất bản vi phạm lịch cố định, giới hạn giờ học/ngày hoặc deadline.
3. **Human-in-the-loop làm chốt chặn cuối:** Người dùng luôn xem trước, chỉnh sửa và phê duyệt (`Approve` / `Reject`) bản đề xuất trước khi lưu thành lịch chính thức.

---

## 🏗️ 2. Kiến trúc Hệ thống (System Architecture)

Hệ thống được thiết kế theo mô hình 4 thành phần tách biệt để đảm bảo tính minh bạch, dễ kiểm thử và khả năng chịu lỗi (Fault Tolerance):

```text
┌─────────────────────┐      1. Nhập Task / Yêu cầu       ┌──────────────────────────┐
│   Frontend Client   │ ────────────────────────────────▶ │      Backend Core        │
│  (Next.js / React)  │ ◀──────────────────────────────── │ (NestJS / TS / Prisma)   │
└─────────────────────┘   4. Hiển thị Proposal & Lý do    └────────────┬─────────────┘
           │              (Chờ User Approve / Edit)                    │
           │                                             ┌─────────────┴─────────────┐
           │ 5. Xác nhận lưu lịch                        ▼                           ▼
           ▼                                  ┌────────────────────┐      ┌─────────────────────┐
┌─────────────────────┐                       │     AI Service     │      │  Scheduling Engine  │
│  PostgreSQL (DB)    │                       │  (LLM + Zod Guard) │      │   (Deterministic)   │
│  - StudyBlock       │                       │  - Task Analyzer   │      │  - Hard Constraints │
│  - ProgressLog      │                       │  - AI Planner      │      │  - Infeasible Check │
└─────────────────────┘                       └────────────────────┘      └─────────────────────┘
