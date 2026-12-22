# 06 — Giả định & Câu hỏi mở (Gói 1.0)

> Mục tiêu: liệt kê minh bạch mọi giả định đã dùng để thiết kế Gói 1.0 và các điểm mâu thuẫn/thiếu thông tin cần PM chốt. Không tự quyết nghiệp vụ vượt phạm vi.

## 1) Giả định đã dùng (chuẩn tạm kiểm thử Gate 2)

> **Trạng thái cập nhật (21/12/2026):** `A-01` đến `A-17` đã được PM duyệt **làm chuẩn tạm chính thức cho kiểm thử Gate 2** (giữ nguyên toàn bộ con số). Vẫn cần PM chốt lại khi chuyển sang triển khai/production.

| ID | Giả định | Tác động | Trạng thái |
|---|---|---|---|
| A-01 | Buffer chuyển tiếp mặc định **15 phút**; có thể ghi đè theo event (`buffer_override_minutes`, nullable) hoặc chỉnh ở profile. | Ảnh hưởng slot xếp được/ngày. | **ĐÃ DUYỆT chuẩn tạm Gate 2** |
| A-02 | Ngưỡng cảnh báo quá tải ngày: cảnh báo khi > **8 giờ** học tự xếp/ngày, cảnh báo mạnh khi > **10 giờ**/ngày. | Ảnh hưởng cảnh báo UX và logic soft-constraint. | **ĐÃ DUYỆT chuẩn tạm Gate 2** |
| A-03 | Giới hạn học liên tục mặc định **90 phút**, sau đó gợi ý nghỉ **10 phút**. | Ảnh hưởng cách chia block. | **ĐÃ DUYỆT chuẩn tạm Gate 2** |
| A-04 | Chunk tối thiểu khi chia task lớn: **30 phút** (`min_chunk_minutes`). Phần lẻ < 30p phải gộp hoặc báo conflict. | Tránh tạo block vụn 5–10 phút. | **ĐÃ DUYỆT chuẩn tạm Gate 2** |
| A-05 | Q4: MVP dùng **100% Draft → Preview/Diff → Confirm** (không có công tắc tự động ghi đè). | Đúng Human-in-the-loop; đơn giản hoá MVP. | **ĐÃ DUYỆT chuẩn tạm Gate 2** |
| A-06 | "Chỉnh sửa đề xuất" ở MVP là chỉnh form giờ/phân bổ block trong preview (không kéo-thả nâng cao). | Giữ scope nhỏ, vẫn đáp ứng AC Story 1. | **ĐÃ DUYỆT chuẩn tạm Gate 2** |
| A-07 | Ngủ < 6 giờ chỉ **cảnh báo + yêu cầu xác nhận tiếp tục**; engine không tự đẩy bài vào khung ngủ mặc định. | Đúng guardrail nhân văn. | **ĐÃ DUYỆT chuẩn tạm Gate 2** |
| A-08 | Múi giờ mặc định `Asia/Ho_Chi_Minh`, lưu UTC + timezone người dùng. Ranh giới ngày tính theo `00:00` local timezone; block qua nửa đêm tách theo ngày khi tính tải. | Ảnh hưởng deadline/nhắc học/thống kê. | **ĐÃ DUYỆT chuẩn tạm Gate 2** |
| A-09 | Q7 mặc định: đăng nhập email/mật khẩu; thông báo trong app; Sprint 2 tuần; mục tiêu phản hồi "vài giây". | Ảnh hưởng Auth/Notification/hiệu năng. | **ĐÃ DUYỆT chuẩn tạm Gate 2** |
| A-10 | LLM timeout **< 10 giây**, retry tối đa **1 lần**, sau đó fallback rule-based. | Tránh treo UI; giữ trải nghiệm. | **ĐÃ DUYỆT chuẩn tạm Gate 2** |
| A-11 | Rate limit "Đề xuất lịch tối ưu": debounce UI + tối đa **20 lần/user/ngày**. | Kiểm soát chi phí AI/compute. | **ĐÃ DUYỆT chuẩn tạm Gate 2** |
| A-12 | SLA hiệu năng: API thường < 2 giây; tạo draft (không LLM hoặc LLM nhanh) mục tiêu vài giây. | Kỳ vọng UX. | **ĐÃ DUYỆT chuẩn tạm Gate 2** |
| A-13 | Tải Beta mục tiêu **~100 sinh viên đồng thời**. | Quy mô hạ tầng ban đầu. | **ĐÃ DUYỆT chuẩn tạm Gate 2** |
| A-14 | Công thức "Tổng thời gian đã học" (GĐ1): tổng `actual_minutes` của task DONE trong tuần, hoặc tổng phút block COMPLETED (khi có tracking). | Ảnh hưởng màn Tiến độ. | **ĐÃ DUYỆT chuẩn tạm Gate 2** (PM chốt công thức cuối khi triển khai) |
| A-15 | Quiet hours/gộp thông báo: không gửi nhắc học trong khung ngủ; gộp thông báo thay đổi liên tiếp trong 5 phút. | Tránh spam, đúng nhân văn. | **ĐÃ DUYỆT chuẩn tạm Gate 2** |
| A-16 | Kênh gửi link Quên/Đặt lại mật khẩu MVP: email (cần hạ tầng gửi mail) **hoặc** cơ chế tạm an toàn khác; chưa chốt. Mâu thuẫn tạm với Q7 "chỉ in-app notification". | Ảnh hưởng thiết kế Auth. | **ĐÃ DUYỆT chuẩn tạm Gate 2** (cần PM chốt kênh thực tế trước code) |
| A-17 | Stale Draft dùng optimistic concurrency (`expectedBaseVersionId`/`version_number`) + kiểm tra `planning_state_revision` (hoặc input hash) dữ liệu nền. | Chống ghi đè lịch cũ khi dữ liệu nền đổi. | **ĐÃ DUYỆT chuẩn tạm Gate 2** |
| A-18 | `TASK.estimated_minutes` là số nguyên dương (phút, > 0), không thập phân/âm/chuỗi; trần hợp lệ **2400 phút (40h)** (chuẩn tạm Gate 2, có thể cấu hình). | Chặn input xấu/treo engine (TC-07). | **CHUẨN TẠM Gate 2 — CHỜ PM CHỐT** |
| A-19 | Sửa lịch lặp tuần có ngoại lệ theo buổi (`recurrence_parent_id` + `original_start_at`, `is_exception_cancelled`) (TC-12). Confirm có `idempotencyKey`/chống bấm đúp (TC-21). | Đảm bảo lịch lặp và confirm an toàn. | **CHUẨN TẠM Gate 2 — CHỜ PM CHỐT** |

## 2) Mâu thuẫn / điểm khuyết từ tài liệu nguồn

| ID | Vấn đề | Nguồn | Tác động | Trạng thái / Đề xuất xử lý |
|---|---|---|---|---|
| C-01 | **Story 2 (Mục 10) khuyết AC nguyên văn trong bản trích yếu tài liệu gốc hiện có.** Tài liệu gốc EduMind **có xuất hiện mô tả Story 2 (Conflict Rescheduling)** với câu chữ *"tự động tính toán lại... cập nhật timeline mới"*, *"Đã điều chỉnh lịch học..."* — nhưng chỉ là mô tả ngắn, không phải acceptance criteria đầy đủ. | `EDUMIND_PROJECT_CONTEXT.md` mục 5.2, 8.2 + mô tả Conflict Rescheduling trong tài liệu gốc | Câu chữ "tự động..."/thì quá khứ dễ bị hiểu thành auto-apply. | **CHƯA CÓ AC NGUYÊN VĂN.** Quyết định **`A-05` (100% Draft → Confirm) của PM được ưu tiên tuyệt đối**: Story 2 trong MVP là **AI/Engine đề xuất bản nháp → người dùng xem trước diff Cũ/Mới → xác nhận → mới áp dụng**. Chặn auto-apply và thông báo thì quá khứ. Mọi điều chỉnh khi phát sinh việc đột xuất (tăng ca) phải tạo **bản nháp mới + diff Cũ/Mới + lý do + Xác nhận/Hủy**, không tự lưu đè. PM bổ sung AC Story 2 nguyên văn nếu muốn mở rộng sau GĐ1. |
| C-02 | Phạm vi MVP mâu thuẫn: Mục 9 gộp Smart Planner + Knowledge Hub; Mục 12 MoSCoW xếp Knowledge Hub là Should-have; Mục 22 đẩy sang GĐ2. | Context mục 8.1 | Rủi ro làm quá scope. | Đã chốt theo MoSCoW/GĐ1: **KHÔNG** đưa Knowledge Hub/RAG vào GĐ1. |
| C-03 | **Mục 14.2 (Soft Constraints) bị khuyết trong tài liệu nguồn.** Nội dung soft constraints trong Pack 1.0 là suy luận thiết kế. | Tài liệu nguồn / yêu cầu refine | Có thể lệch kỳ vọng PM. | Giữ nhãn **`[GIẢ ĐỊNH — CẦN ĐỐI CHIẾU MỤC 14.2 KHUYẾT TRONG TÀI LIỆU NGUỒN]`** ở `03`; dùng `A-01 → A-04` làm **chuẩn kiểm thử Gate 2**. PM xác nhận/bổ sung sau. |
| C-04 | Ngưỡng "8–10 giờ/ngày" chưa chốt con số duy nhất; buffer 15 phút chưa được xác nhận trong tài liệu nguồn. | Context mục 6.2/8 | Logic cảnh báo/slot khác nhau. | Đã được PM duyệt làm chuẩn tạm Gate 2 qua `A-01`, `A-02` (vẫn cần chốt cuối khi triển khai). |
| C-05 | Q4 chưa chốt chính thức trong tài liệu nguồn (xác nhận 100% hay có auto). | Context mục 8.1/8.3 | Ảnh hưởng quyền tự động của hệ thống. | Đã được PM duyệt chuẩn tạm Gate 2: 100% Draft/Confirm (`A-05`). |
| C-06 | Workspace có **11 file đang unstaged delete** (lịch sử prototype `edumind/prototypes/task-analyzer/*`, `.gitignore`, `AGENTS.md`, `README.md` trước khi tạo lại AGENTS). | `git status` khi audit | Rủi ro mất file ngoài ý muốn; có thể gây nhầm khi commit. | **ĐÃ CHỐT (21/12/2026): PM xác nhận chủ đích xóa.** Không khôi phục 11 file cũ. Sẽ tạo lại `.gitignore` mới khi bắt đầu viết code. |
| C-07 | Q7 nói "notification trong app" nhưng luồng quên mật khẩu thường cần kênh email. | Q7 vs flow Auth | Mâu thuẫn thiết kế Auth MVP. | Chuẩn tạm Gate 2 theo `A-16`; PM chốt kênh reset password thực tế trước code. |

## 3) Câu hỏi mở cần PM trả lời (ưu tiên)

### Phạm vi & nghiệp vụ
1. Bổ sung **Story 2** nguyên văn (điều chỉnh lịch đột xuất) nếu PM muốn mở rộng sau GĐ1: actor, trigger, acceptance criteria? Trong MVP áp dụng `A-05`: AI/Engine chỉ đề xuất bản nháp, người dùng xác nhận trước khi áp dụng (100% Draft → Confirm).
2. Chốt cuối **ngưỡng quá tải ngày** (8h/10h/2 mức) khi triển khai.
3. Chốt cuối **buffer 15 phút** và cơ chế `buffer_override_minutes` theo event.
4. Có cho phép **tự động dời task chưa khóa** sau khi user bật công tắc (Q4-B) hay giữ 100% confirm (Q4-A)?
5. Mức "chỉnh sửa đề xuất" ở MVP: chỉ form giờ hay cần kéo-thả?
6. Xác nhận nội dung **Soft Constraints (Mục 14.2 bị khuyết)**.

### Kỹ thuật/vận hành (chưa chốt)
7. Tech stack chính thức (frontend/backend/DB)?
8. Ngân sách API AI/tháng và giới hạn rate?
9. SLA phản hồi tối đa cho "Đề xuất lịch tối ưu" (p95)?
10. Số người dùng Beta đồng thời dự kiến?
11. Timeout/retry LLM (đề xuất 10s + retry 1) và hạn mức bấm "Đề xuất lịch"/user/ngày?
12. Kênh reset mật khẩu (email hay phương án khác)?

### Dữ liệu & bảo mật
13. Yêu cầu xác thực email bắt buộc khi đăng ký hay để sau?
14. Chính sách lưu/xoá dữ liệu người dùng (retention)?
15. Công thức "Tổng thời gian đã học" dùng `actual_minutes` task DONE hay block COMPLETED?

## 4) Rủi ro nếu giả định sai

- Nếu buffer quá nhỏ: lịch bị sát, người dùng trễ thực tế.
- Nếu ngưỡng tải quá cao: trải nghiệm quá tải, trái mục tiêu "nhân văn".
- Nếu cho auto-apply sớm: vi phạm Human-in-the-loop và làm mất niềm tin.
- Nếu không có Story 2 AC rõ: ca làm đổi đột xuất (persona Quang) dễ bị hiểu sai thành tự ghi đè lịch.
- Nếu không kiểm tra Stale Draft (cả version lẫn revision dữ liệu nền): lịch mới có thể bị ghi đè ngầm bởi draft cũ.
- Nếu chunk quá nhỏ/không kiểm soát: lịch bị vụn, khó theo.
- Nếu không có kênh reset mật khẩu rõ ràng: người dùng bị khoá tài khoản ở MVP.
- Nếu không có idempotency confirm: bấm đúp có thể tạo trùng version/log/notification.
- Nếu không validate `estimated_minutes` chặt: input xấu có thể làm engine treo hoặc sinh lịch vô nghĩa.
