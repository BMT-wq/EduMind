# 04 — Wireframe Story 1 (Web Responsive)

> Phạm vi: luồng Story 1 Smart Planner (Must-have 1–8 liên quan). Web Responsive, Desktop + Mobile-first.
> Persona: **Quang** (21, CNTT, học ~40h/tuần, làm thêm tối/cuối tuần, ca làm hay đổi đột xuất, múi giờ `Asia/Ho_Chi_Minh`).

## Nguyên tắc UI

- Ngôn ngữ tiếng Việt, nhãn nút rõ hành động.
- Mobile-first: nội dung xếp dọc, nút chính nằm cuối màn hình/dễ chạm.
- Desktop: chia 2 cột (nhập liệu/danh sách bên trái, lịch/preview bên phải).
- Mọi hành động AI đều có trạng thái "bản nháp" và cần xác nhận.
- Nhãn trạng thái rõ: **CHƯA ÁP DỤNG** / **ĐÃ ÁP DỤNG** / **ĐÃ CŨ (STALE)**.

---

## Màn hình 1 — Nhập nhiệm vụ & thiết lập lịch cố định / khung giờ khóa

### Desktop (ASCII)

```text
+----------------------------------------------------------------------------------+
| EduMind | Hôm nay nên học gì?                         [Chuông] [Quang ▾] [Đăng xuất] |
+--------------------------+-------------------------------------------------------+
| (A) THÊM NHIỆM VỤ        | (C) LỊCH TUẦN (xem nhanh)                             |
| Tên nhiệm vụ *           | [< Tuần này >]  [Đề xuất lịch tối ưu]                 |
| [Học Lập trình Python..] |  T2   T3   T4   T5   T6   T7   CN                     |
| Môn học                  |  [Lớp]     [Lớp]          [Làm]                       |
| [Lập trình]              |        [Làm]     [Làm]   [Làm]                       |
| Deadline * [..../..../..] |  [Bữa trưa 12:00-13:00 - KHÓA]                        |
| Thời lượng (phút) * [120]|  [Ngủ 23:00-06:00 - KHÓA]                             |
| (số nguyên 1..2400)      |  (Các block học đã xác nhận hiển thị ở đây)           |
| (>2400p: chia nhỏ task)  |                                                       |
| Ưu tiên [Cao ▾]          |                                                       |
| [Lưu nhiệm vụ]           |                                                       |
|--------------------------|-------------------------------------------------------|
| (B) LỊCH CỐ ĐỊNH/KHÓA    | (D) DANH SÁCH NHIỆM VỤ                                 |
| Loại [Ca làm thêm ▾]     | [ ] Học Python  | 120p | Cao | Hạn: 24/12 20:00 [Sửa] |
| Tiêu đề [Làm thêm tối]   | [ ] Ôn CSDL     |  60p | TB  | Hạn: 26/12 20:00 [Sửa] |
| Bắt đầu [18:00] Kết thúc[22:00] | [x] Nộp bài...  |  30p | Cao | Đã xong         |
| Ca đêm: kết thúc [01:00] [+1 ngày ▾] |                                       |
| [x] Lặp lại hàng tuần    |                                                       |
|     Ngày: [T2][T3][T4][T5][T6]  |                                                 |
| [x] Khóa (không cho AI   |                                                       |
|     xếp đè)              |                                                       |
| Đệm riêng (phút, tùy chọn)|                                                       |
| [  ] (trống = dùng mặc định 15p) |                                               |
| Khi sửa sự kiện lặp:     |                                                       |
| [Chỉ buổi này ▾]         |                                                       |
| [Lưu lịch cố định]       |                                                       |
+--------------------------+-------------------------------------------------------+
```

### Mobile (ASCII)

```text
+----------------------------------+
| ☰ EduMind        [Chuông] [Quang] |
| "Hôm nay tôi nên học gì?"         |
+----------------------------------+
| [Nhiệm vụ] [Lịch cố định] [Tuần]  |  <- tab
+----------------------------------+
| Tên nhiệm vụ *                    |
| [Học Lập trình Python        ]    |
| Deadline * [24/12/2026 20:00]     |
| Thời lượng (phút) * [120]         |
| (số nguyên 1..2400, không thập phân)|
| (>2400p: hãy chia thành task con) |
| Ưu tiên [Cao ▾]                   |
| [ Lưu nhiệm vụ ] (nút chính)      |
+----------------------------------+
| Thêm lịch cố định                 |
| Loại [Ca làm thêm ▾]              |
| Bắt đầu [18:00] Kết thúc [22:00]  |
| Ca đêm: kết thúc [01:00] [+1 ngày▾]|
| [x] Lặp lại hàng tuần (T2-T6)     |
| Khi sửa sự kiện lặp: [Chỉ buổi này▾]|
| [x] Khóa (AI không xếp đè)        |
| Đệm riêng (phút, tùy chọn) [   ]  |
| (để trống = dùng mặc định 15 phút)|
| [ Lưu lịch cố định ]              |
+----------------------------------+
| [ Đề xuất lịch tối ưu ] (nổi bật) |
+----------------------------------+
```

### Component & hành vi

| Component | Hành vi |
|---|---|
| Form nhiệm vụ | Bắt buộc: tên, deadline, thời lượng là **số nguyên dương** (parse strict `1..2400` phút, không dùng `parseInt("1.5")`/`parseInt("12abc")`). Giá trị > 2400p / 40h bị **chặn cứng kèm thông điệp** "Quá 2400 phút. Hãy chia nhỏ thành nhiều nhiệm vụ con." (TC-07). Deadline chỉ chặn `<= now`; deadline tương lai sát giờ vẫn lưu được, engine trả conflict (TC-06). Ưu tiên mặc định Trung bình. ownerId lấy từ session. |
| Nút "Lưu nhiệm vụ" | Validate client + server. Thành công: toast "Đã lưu nhiệm vụ". Lỗi: giữ form, hiện lỗi tại trường. |
| Form lịch cố định/khóa | Loại: Lớp học/Ca làm thêm/Cá nhân cố định/Ngủ/Bữa ăn/Khác. "Khóa" bật mặc định cho ngủ/bữa ăn. |
| "Lặp lại hàng tuần" | Bật/tắt `recurrence_rule` (MVP: lặp tuần theo ngày chọn). Tắt = sự kiện 1 lần. |
| Sửa sự kiện lặp tuần (TC-12) | Khi sửa event có lặp, người dùng chọn phạm vi **"Chỉ buổi này"** (tạo ngoại lệ cho lần xuất hiện đó) hoặc **"Toàn bộ chuỗi lặp"** (cập nhật chuỗi gốc). |
| Sự kiện qua đêm (TC-11) | Nếu giờ kết thúc < giờ bắt đầu (vd 23:00→01:00, ngủ 23:00→06:00) → tự hiểu **+1 ngày**; form có ô `[+1 ngày ▾]` / chọn ngày kết thúc cho ca trực, làm đêm. Chỉ chặn `start == end` hoặc datetime đầy đủ `end_at <= start_at`. |
| "Đệm riêng (phút)" | `buffer_override_minutes` nullable. Trống = dùng mặc định profile (15p, chuẩn tạm Gate 2). Ví dụ ca làm xa: 30-45p. |
| Nút "Lưu lịch cố định" | Từ chối nếu trùng event cố định khác (cùng owner). Hiện gợi ý chỉnh giờ. |
| Danh sách nhiệm vụ | Hiển thị task TODO/IN_PROGRESS; lọc trạng thái. "Đánh dấu xong" cập nhật tiến độ (Must-have 7). |
| Tab mobile | Chuyển giữa Nhiệm vụ / Lịch cố định / Tuần; cảnh báo nếu rời khi form chưa lưu. |

---

## Màn hình 2 — Lịch tuần + Nút "Đề xuất lịch tối ưu"

### Desktop (ASCII)

```text
+----------------------------------------------------------------------------------+
| < Tuần 21-27/12/2026 >   [Hôm nay]      Múi giờ: Asia/Ho_Chi_Minh                |
| [Đề xuất lịch tối ưu]  [Xem lịch sử thay đổi]                 [Bộ lọc ▾]         |
+----------------------------------------------------------------------------------+
| Giờ  | T2        | T3        | T4        | T5        | T6        | T7   | CN  |
|------|-----------|-----------|-----------|-----------|-----------|------|-----|
| 06-08| (trống)   | (trống)   | (trống)   | (trống)   | (trống)   |(trống)|trống|
| 08-12| [LỚP CĐ]  | [LỚP CĐ]  | [LỚP CĐ]  | [LỚP CĐ]  | [LỚP CĐ]  |      |     |
| 12-13| [Bữa trưa - KHÓA]....................................................... |
| 13-17| [LỚP CĐ]  | (trống)   | [LỚP CĐ]  | (trống)   | [LỚP CĐ]  |[Làm] |[Làm]|
| 17-18| (trống)   | (trống)   | (trống)   | (trống)   | (trống)   |[Làm] |(trống)|
| 18-22| [Làm thêm]|[Làm thêm] | [Làm thêm]|[Làm thêm] | [Làm thêm]|(trống)|     |
| 22-23| (trống)   | (trống)   | (trống)   | (trống)   | (trống)   |(trống)|(trống)|
| 23-06| [NGỦ - KHÓA]............................................................ |
+----------------------------------------------------------------------------------+
| Gợi ý: Bạn có 2 nhiệm vụ chưa xếp lịch. Bấm "Đề xuất lịch tối ưu" để tạo bản nháp.|
+----------------------------------------------------------------------------------+
```

### Mobile (ASCII)

```text
+----------------------------------+
| < Tuần này >        [Hôm nay]     |
| [Đề xuất lịch tối ưu] (chính)     |
+----------------------------------+
| T2 21/12                          |
| 06:00-08:00  (trống)              |
| 08:00-12:00  [Lớp - Cố định] 🔒   |
| 12:00-13:00  [Bữa trưa - Khóa] 🔒 |
| 13:00-17:00  [Lớp - Cố định] 🔒   |
| 17:00-18:00  (trống)              |
| 18:00-22:00  [Làm thêm - Cố định]🔒|
| 22:00-23:00  (trống)              |
| 23:00-06:00  [Ngủ - Khóa] 🔒      |
+----------------------------------+
| T3 22/12 ...                      |
+----------------------------------+
| Chú thích: 🔒 khóa/cố định | ô trống = có thể xếp học |
+----------------------------------+
```

### Component & hành vi

| Component | Hành vi |
|---|---|
| Nút "Đề xuất lịch tối ưu" | Mở luồng sinh draft. Disabled khi loading. Nếu thiếu dữ liệu: dẫn tới Empty State có hướng dẫn. |
| Lưới lịch tuần | Hiển thị block `FIXED/LOCKED/ACTIVE`. Block khóa có icon ổ khóa + nhãn chữ, không cho sửa bằng kéo-thả. |
| Nút "Hôm nay" | Cuộn/nhảy về ngày hiện tại. |
| "Xem lịch sử thay đổi" | Mở Màn hình 4 (Activity Log). |
| Click block | Mở chi tiết (tên, thời gian, loại, lý do nếu là block đề xuất). |

---

## Màn hình 3 — Xem trước bản nháp & So sánh Cũ / Mới (Explainability)

> Ví dụ minh họa dùng dữ liệu nhất quán với Screen 2: T2 làm thêm 18:00-22:00 (khóa), T3 chiều trống, ngủ 23:00-06:00, bữa trưa 12:00-13:00.
> Mọi block học minh họa đều **không trùng** lịch cố định/khóa và **đúng số phút**.

### Desktop (ASCII)

```text
+----------------------------------------------------------------------------------+
| BẢN NHÁP ĐỀ XUẤT (CHƯA ÁP DỤNG)                    [Hủy bỏ] [Xác nhận áp dụng]  |
+-----------------------------------+----------------------------------------------+
| (A) SO SÁNH CŨ / MỚI               | (B) LỊCH TUẦN (BẢN NHÁP)                     |
| CŨ (đang áp dụng)                 | T2                                           |
| - T2 17:15-17:45: Trống           |  17:15-17:45 [Học Python 30p] (MỚI) 🧠       |
| - T3 14:00-15:00: Ôn CSDL (60p)   |  18:00-22:00 [Làm thêm - KHÓA] 🔒            |
| - T4 06:30-07:30: Trống           | T3                                           |
|                                    |  14:00-15:30 [Học Python 90p] (MỚI) 🧠       |
| MỚI (đề xuất)                     |  (15:30-15:40 nghỉ 10p, không xếp học)       |
| + MỚI  T2 17:15-17:45 Học Python  | T4                                           |
|        (30p)                       |  06:30-07:30 [Ôn CSDL 60p] (ĐÃ DỜI) 🧠      |
| + MỚI  T3 14:00-15:30 Học Python  |                                              |
|        (90p)                       |  [Lớp/Bữa trưa/Làm/Ngủ] giữ nguyên (KHÓA)    |
| ~ DỜI  Ôn CSDL: T3 14:00-15:00     |                                              |
|        -> T4 06:30-07:30 (60p)     |  [Chỉnh sửa block được chọn]                  |
|                                    |  Block: [Học Python - T3 14:00-15:30]        |
| Khung Explainability (lý do):      |  Bắt đầu [14:00] Kết thúc [15:30]            |
| - "Học Python được xếp trước vì    |  [Cập nhật bản nháp]                          |
|   ưu tiên Cao và deadline 24/12."  |                                              |
| - "T2 17:15-17:45: đặt sau lớp     |                                              |
|   (kết thúc 17:00) và chừa 15p     |                                              |
|   buffer trước ca làm 18:00."      |                                              |
| - "Ôn CSDL được dời sang T4 06:30  |                                              |
|   vì khung T3 14:00 đã ưu tiên cho |                                              |
|   Python (deadline gần hơn)."      |                                              |
| - "Không xếp vào 18:00-22:00 vì    |                                              |
|   trùng ca làm thêm (đã khóa)."    |                                              |
+-----------------------------------+----------------------------------------------+
| Cảnh báo (ví dụ minh họa ngày CN - khung trống 12h: 06:00-12:00 + 17:00-23:00):  |
| [!] Tổng giờ học tự xếp ngày CN = 9.0h (>8h, chuẩn tạm Gate 2).                   |
| Hành động: [Dời việc ưu tiên thấp]  [Chỉnh deadline/thời lượng]                  |
| Xác nhận:  [ ] Tôi hiểu cảnh báo và vẫn muốn tiếp tục áp dụng bản nháp này       |
+----------------------------------------------------------------------------------+
```

### Mobile (ASCII)

```text
+----------------------------------+
| BẢN NHÁP (CHƯA ÁP DỤNG)          |
| [Hủy bỏ]            [Xác nhận]    |
+----------------------------------+
| [So sánh Cũ/Mới] [Lý do] [Cảnh báo]|
+----------------------------------+
| THẺ 1 (MỚI)                       |
| Môn: Học Python (30p)             |
| Từ: Trống -> T2 17:15-17:45       |
| Vì sao: Ưu tiên Cao, deadline gần;|
| chừa 15p sau lớp và 15p trước ca  |
| làm 18:00.                        |
| [Chỉnh giờ]                      |
+----------------------------------+
| THẺ 2 (MỚI)                       |
| Môn: Học Python (90p)             |
| Từ: Trống -> T3 14:00-15:30       |
| Vì sao: Xếp 90p liên tục tối đa,  |
| sau đó nghỉ 10p; không trùng khóa.|
| [Chỉnh giờ]                      |
+----------------------------------+
| THẺ 3 (ĐÃ DỜI)                    |
| Môn: Ôn CSDL (60p)                |
| Từ: T3 14:00-15:00 -> T4 06:30-07:30 |
| Vì sao: Nhường T3 chiều cho Python|
| (ưu tiên cao/deadline gần hơn).   |
| [Chỉnh giờ]                      |
+----------------------------------+
| Cảnh báo (ví dụ CN, trống 12h):   |
| Tổng học tự xếp CN = 9.0h (>8h).  |
| [Dời việc ưu tiên thấp]           |
| [Chỉnh deadline/thời lượng]       |
| [ ] Tôi hiểu cảnh báo và vẫn muốn |
|     tiếp tục áp dụng bản nháp này |
+----------------------------------+
| [Xác nhận áp dụng] (cố định dưới) |
+----------------------------------+
```

### Component & hành vi

| Component | Hành vi |
|---|---|
| Banner "CHƯA ÁP DỤNG" | Luôn hiển thị để user biết lịch chưa lưu. |
| Panel Cũ/Mới | Diff dạng danh sách: Mới (xanh), Đã dời (vàng), Bỏ đề xuất (xám). Không có "xóa task". |
| Khung Explainability | Mỗi thay đổi có lý do ngắn gọn, tiếng Việt. Nếu AI lỗi: hiện lý do rule-based + nhãn minh bạch. |
| "Chỉnh sửa block" | Chỉ chỉnh block DRAFT, trong slot không khóa. Nếu chọn giờ trùng khóa -> lỗi ngay, không áp dụng. |
| Nút "Cập nhật bản nháp" | Cập nhật block trong draft (chưa áp dụng ACTIVE), rồi chạy re-validate xung đột/ràng buộc. |
| Nút "Xác nhận áp dụng" | Gửi `draftId + expectedBaseVersionId + expectedPlanningRevision + idempotencyKey`. Disabled khi đang gửi hoặc có warning chưa được acknowledge. |
| Nút "Hủy bỏ" | Đóng preview, không đổi lịch hiện tại. |
| Cảnh báo quá tải/ngủ ít | Hành động xử lý là nút riêng: "Dời việc ưu tiên thấp", "Chỉnh deadline/thời lượng". Checkbox xác nhận riêng: "Tôi hiểu cảnh báo..." Không tự xóa task. |
| Stale Draft | Nếu nhận 409: hiện lỗi stale, giữ lịch mới nhất, nút "Tạo lại bản nháp mới". |

---

## Màn hình 4 — Lịch sử thay đổi (Activity Log) & Hoàn tác (Rollback)

### Desktop (ASCII)

```text
+----------------------------------------------------------------------------------+
| Lịch sử thay đổi & Hoàn tác                                                      |
+----------------------------------------------------------------------------------+
| Thời gian        | Hành động                 | Tác nhân | Lý do        | [Xem]    |
|------------------|---------------------------|----------|--------------|----------|
| 21/12 09:10      | Áp dụng lịch đề xuất #12  | Quang    | Xác nhận     | [Chi tiết]|
| 21/12 09:09      | Tạo bản nháp #12          | Hệ thống | Đề xuất tối ưu| [Chi tiết]|
| 20/12 18:30      | Cập nhật ca làm thêm      | Quang    | Đổi ca       | [Chi tiết]|
| 20/12 08:00      | Áp dụng lịch đề xuất #10  | Quang    | Xác nhận     | [Chi tiết]|
+----------------------------------------------------------------------------------+
| Chi tiết phiên bản #10 (phiên bản trước)              [Khôi phục phiên bản #10]  |
| - T3 14:00-15:00: Ôn CSDL (60p)                                                 |
| - T2 17:15-17:45: Trống                                                         |
| - T4 06:30-07:30: Trống                                                         |
| - Không có block Học Python                                                      |
| [Xem so sánh với lịch hiện tại]                                                  |
| Lưu ý: Khi khôi phục, hệ thống kiểm tra lại lịch cố định/khóa, trạng thái TASK,  |
| giờ ngủ và buffer hiện hành.                                                      |
| Ví dụ nhãn: #13 = "Khôi phục từ #10" (trigger = ROLLBACK) để phân biệt version    |
| do rollback tạo.                                                                  |
+----------------------------------------------------------------------------------+
```

### Mobile (ASCII)

```text
+----------------------------------+
| Lịch sử thay đổi                  |
+----------------------------------+
| 21/12 09:10  Đã áp dụng lịch #12  |
| bởi Quang  (Đang áp dụng)   [Xem] |
|----------------------------------|
| 20/12 08:00  Đã áp dụng lịch #10  |
| bởi Quang    [Xem] [Chọn khôi phục]|
+----------------------------------+
| Xác nhận khôi phục phiên bản #10? |
| - Chọn đích cụ thể #10 (không     |
|   hoàn tác tuần tự).              |
| - Re-validate lịch cố định/khóa,  |
|   TASK, giờ ngủ, buffer hiện tại. |
| - Nếu có xung đột: tạo bản nháp   |
|   khôi phục để bạn xem trước.     |
| - Lịch hiện tại vẫn được lưu lại. |
| [Hủy] [Xác nhận khôi phục #10]    |
+----------------------------------+
```

### Component & hành vi

| Component | Hành vi |
|---|---|
| Danh sách log | Sắp xếp mới nhất trước. Mỗi mục: thời gian, hành động, tác nhân (User/Hệ thống/AI Planner), lý do. |
| "Xem chi tiết" | Hiển thị diff tóm tắt của phiên bản (trước/sau). |
| "Khôi phục phiên bản #..." | Chọn **phiên bản đích cụ thể** (#10, #11...), không phải nút "Hoàn tác" tuần tự (tránh vòng lặp v3→v2→v3). Chỉ hiển thị ở bản cũ hợp lệ (không phải ACTIVE hiện tại); hết bản gốc hợp lệ thì vô hiệu hóa kèm giải thích. Re-validate cả FIXED/LOCKED, TASK hiện tại (DONE/ARCHIVED/xóa → bỏ qua hoặc cảnh báo), `sleep_start/end` và buffer hiện hành. Mở dialog xác nhận. |
| Nhãn "Khôi phục từ #..." | Version tạo bởi rollback (`trigger = ROLLBACK`, `restored_from_version_id`) hiển thị nhãn nguồn, VD **#13 — Khôi phục từ #10**. |
| Dialog xác nhận khôi phục | Nêu rõ: sẽ re-validate với FIXED/LOCKED hiện tại; nếu xung đột thì tạo draft khôi phục (không ghi đè). |
| Sau khôi phục | Nếu hợp lệ: tạo version ACTIVE mới từ snapshot + log `ROLLBACK_SCHEDULE_VERSION`. Nếu xung đột: mở preview draft khôi phục + cảnh báo. |

---

## Ghi chú responsive & accessibility (mức thiết kế)

- Nút chính tối thiểu 44px chiều cao (touch target).
- Màu không phải tín hiệu duy nhất: trạng thái khóa/cảnh báo có icon + nhãn chữ.
- Form có label, thông báo lỗi gắn với trường.
- Bàn phím: tab được qua các nút Xác nhận/Hủy/Chỉnh sửa.
- Nội dung cảnh báo viết rõ ràng, không đổ lỗi cho người dùng.
- Block "ĐÃ DỜI/MỚI/CHƯA ÁP DỤNG" luôn có nhãn chữ, không chỉ màu.
