# 03 — Đặc tả Scheduling Engine (MVP Giai đoạn 1)

## 1) Phân tách trách nhiệm: AI Planner vs Scheduling Engine

| Thành phần | Vai trò | Được phép | Không được phép |
|---|---|---|---|
| **AI Planner** (LLM, qua `IExplanationPort`) | Phân tích ngữ cảnh ưu tiên, diễn giải lý do đề xuất bằng tiếng Việt dễ hiểu; gợi ý nhãn/cách diễn đạt | Đọc bản tóm tắt input đã lọc ownerId; trả về explanation/suggestion text | Ghi trực tiếp DB; ghi đè giờ khóa/lịch cố định; xóa task; tự "áp dụng" lịch |
| **Scheduling Engine** (rule-based/heuristic, backend) | Kiểm tra ràng buộc, tìm slot trống, xếp block học, phát hiện xung đột/quá tải, sinh `DraftSchedule` | Tính toán trên dữ liệu ownerId; tạo bản nháp (DRAFT) | Gọi mạng ngoài; tự lưu ACTIVE; tự thay đổi task/locked event |

**Nguyên tắc vàng:** AI đề xuất — Engine kiểm tra — User xác nhận — Hệ thống mới lưu.

## 2) Đầu vào / Đầu ra

### Đầu vào (đã validate)
- `ownerId` (suy ra từ session/token, không nhận từ client), `timezone` (mặc định `Asia/Ho_Chi_Minh`).
- Danh sách `Task` có deadline/thời lượng/priority/status=`TODO|IN_PROGRESS`.
- `CalendarEvent` cố định/khóa trong khoảng lập lịch (hiệu lực `FIXED|LOCKED`, không `ARCHIVED`), đã mở rộng recurrence + áp dụng ngoại lệ.
- Hồ sơ: `sleep_start/end`, `preferred_study_windows`, `default_buffer_minutes`, `max_continuous_study_minutes`, `break_minutes`, `min_chunk_minutes`, `max_task_minutes`, ngưỡng tải ngày.
- `planning_window` (vd: 7 ngày tới), `now`, `activeVersionId`, `planning_state_revision`.

### Đầu ra
- `DraftSchedule` (version DRAFT) gồm `ScheduleBlock[]` đề xuất + `baseVersionId` + `basePlanningRevision`.
- `warnings[]` (quá tải, ngủ < 6h, deadline sát, stale/conflict khi rollback).
- `conflicts[]` (task không xếp được, lý do, `unscheduledMinutes`).
- `explanations[]` gắn theo block/thay đổi (từ rule; LLM bổ sung ngôn ngữ nếu khả dụng).
- `diff` so với lịch ACTIVE hiện tại (thêm/dời/bỏ đề xuất/giữ nguyên).

## 3) Ràng buộc cứng (Hard Constraints — Mục 14.1)

1. **Không xếp đè sự kiện cố định/khung giờ khóa.**
   - Nguồn: `CALENDAR_EVENT` hiệu lực có `status` thuộc `FIXED|LOCKED` (lớp học, ca làm thêm, ca trực, bữa trưa, nghỉ gia đình, ngủ). `ARCHIVED` không còn chặn slot.
   - Engine coi các khoảng hiệu lực này là *vùng cấm tuyệt đối*; không cắt/xén/di chuyển chúng.

2. **Deadline: phải hoàn thành trước hạn; ưu tiên nhiệm vụ sắp đến hạn.**
   - Mọi block của task phải kết thúc `<= task.deadline_at - buffer_liên_quan` (nếu áp dụng).
   - Form validation **chỉ chặn `deadline_at <= now`** (quá khứ hoặc đúng hiện tại, TC-05). Deadline tương lai nhưng sát giờ (`0 < time_left < estimated_minutes`) **vẫn cho lưu task**; engine xử lý thành conflict (`unscheduledMinutes`) + đề xuất chỉnh deadline/thời lượng, **không tự xóa task** (TC-06).
   - Nếu không đủ slot trước deadline: không "bịa" lịch hợp lệ; trả conflict + gợi ý hành động cho user.

3. **Thời gian chuyển tiếp (buffer) giữa 2 hoạt động có khoảng cách.**
   - Mặc định **15 phút** **`[CHUẨN TẠM GATE 2]`**.
   - Ưu tiên áp dụng: `CALENDAR_EVENT.buffer_override_minutes` (nếu có, theo event trước/sau block học) > `USER_PROFILE.default_buffer_minutes` > mặc định 15p.
   - **Phân biệt:** `buffer` là khoảng chuyển tiếp quanh sự kiện `FIXED/LOCKED`/di chuyển ngữ cảnh; **không** đồng nhất với `break_minutes` nghỉ sau học liên tục.
   - Ví dụ: ca làm ở xa có `buffer_override_minutes=30` => block học phải kết thúc trước `start_at - 30p`.
   - **Bất biến buffer (TC-03):** luôn giữ đúng buffer 15p (hoặc override). Nếu khe 75p gặp task 80p thì **không ép giảm buffer** — từ chối khe đó hoặc chia hợp lệ sang khe khác, nhưng buffer vẫn là 15p.

## 4) Ràng buộc mềm (Soft Constraints — Mục 14.2) **`[GIẢ ĐỊNH — CẦN ĐỐI CHIẾU MỤC 14.2 KHUYẾT TRONG TÀI LIỆU NGUỒN; DÙNG CHUẨN TẠM GATE 2]`**

1. **Ưu tiên công việc.**
   - Thứ tự xếp: `HIGH` trước `MEDIUM` trước `LOW`; trong cùng mức ưu tiên, deadline gần hơn trước; nếu bằng nhau thì task tạo trước.
   - Khi xung đột: task ưu tiên thấp bị dời sang slot khác. Ví dụ: "Toán (2h, LOW) dời từ 17:00 sang 06:30 sáng hôm sau vì 17:00 có ca làm; Python (HIGH, deadline gần) giữ nguyên." Thông báo rõ lý do.

2. **Khung giờ ưa thích.**
   - Ưu tiên đặt block vào `preferred_study_windows` (vd sáng/tối). Nếu không đủ, mới dùng slot khác ngoài vùng cấm.

3. **Giới hạn học liên tục & chunking.**
   - Không vượt `max_continuous_study_minutes` (mặc định **90 phút**, chuẩn tạm Gate 2) liên tục; khi chạm ngưỡng chèn nghỉ `break_minutes` (mặc định **10 phút**).
   - Bộ đếm liên tục tính **động** từ các study block liền kề ngay trước trên timeline (xuyên suốt mọi task, cùng ngày local); chỉ reset khi có khoảng trống `>= break_minutes` hoặc có `buffer`/sự kiện `FIXED/LOCKED`/khung ngủ xen giữa.
   - Task lớn được chia chunk: ưu tiên chunk 60–120p, không vượt max liên tục; chunk tối thiểu `min_chunk_minutes` (mặc định **30 phút**). Phần lẻ < min_chunk: thử **balanced split**, thử slot khác, hoặc gộp vào chunk kề nếu không vượt max; chỉ báo conflict "phần lẻ không xếp được" sau khi đã duyệt hết slot hợp lệ (chi tiết Bước 5b).

4. **Giấc ngủ (Sleep Guardrails) — tách 2 lớp.**
   - **Lớp cứng mặc định:** khung ngủ đã cài đặt (`sleep_start`–`sleep_end`, vd 23:00–06:00) là vùng không xếp lịch. Engine không tự ý đẩy bài vào giờ ngủ.
   - **Lớp cảnh báo/xác nhận:** nếu (a) người dùng tự đặt khung ngủ < 6h, hoặc (b) ca làm/lớp cố định ăn vào khung ngủ làm thời gian ngủ khả dụng < 6h, hoặc (c) quỹ giờ ngoài ngủ không đủ để xếp task trước deadline (mùa thi) → engine **không âm thầm vi phạm giờ ngủ**; tạo cảnh báo nguy cơ + đề xuất (dời task ưu tiên thấp, chỉnh deadline/thời lượng, hoặc user tự điều chỉnh khung ngủ). Khi user tick **"Tôi hiểu rủi ro và muốn tiếp tục"**, MVP **cho phép áp dụng bản nháp kèm phần conflict/chưa xếp được** (không chặn cứng việc lưu phần hợp lệ). Tuy nhiên engine **TUYỆT ĐỐI không tự đẩy block học vào khung giờ ngủ đang hiệu lực** — nếu user muốn học trong khung đó, tự chỉnh `sleep_start/end` hoặc thêm block thủ công.
   - Tuyệt đối không tự xóa bớt lịch/nhiệm vụ.

## 5) Cảnh báo quá tải ngày (chuẩn tạm Gate 2)

- Mặc định: cảnh báo khi tổng giờ học tự xếp trong ngày **> 8 giờ**; cảnh báo mạnh khi **> 10 giờ**.
- **Quy ước ranh giới ngày:** tính theo ngày lịch của `user_profile.timezone` (mặc định `Asia/Ho_Chi_Minh`), mốc `00:00` local. Phiên học băng qua nửa đêm (vd 23:00–01:00) được **tách làm 2 phần**: 60p tính cho ngày D, 60p tính cho ngày D+1 khi tính tải ngày/tiến độ.
- Hành vi: chỉ cảnh báo + đề xuất giảm tải/dời task ưu tiên thấp; không tự hủy task.

## 6) Thuật toán xếp lịch (heuristic xác định, MVP)

```text
Input: tasks, fixed_events, locked_windows, profile, window, active_version, planning_state_revision
1. Normalize time -> UTC nội bộ, giữ timezone hiển thị. Quy ước ngày theo timezone.
   - Sự kiện nhập theo giờ trong ngày / recurrence_rule / sleep_start-end: nếu end_time < start_time
     (vd 23:00->01:00, ngủ 23:00->06:00) -> tự hiểu **vắt qua nửa đêm (+1 ngày)**, KHÔNG báo lỗi "end < start".
     Chỉ chặn khi start_time == end_time hoặc datetime đầy đủ có end_at <= start_at (TC-11).
   - Validate task: estimated_minutes parse strict, số nguyên 1..2400 phút (không thập phân/âm/chuỗi);
     > 2400p => chặn cứng ở form validation + gợi ý chia nhỏ task (TC-07).
     deadline_at <= now => chặn (TC-05); deadline tương lai dù sát giờ vẫn hợp lệ, để engine trả conflict (TC-06).
2. Expand recurrence_rule của CALENDAR_EVENT trong planning_window (theo timezone), rồi áp dụng ngoại lệ:
   - Với mỗi occurrence, nếu có bản ghi ngoại lệ khớp (recurrence_parent_id, original_start_at): dùng bản ghi ngoại lệ; nếu is_exception_cancelled=true thì bỏ occurrence.
   - Loại bỏ event ARCHIVED.
   - Build "immutable_busy" THÔ (CHƯA cộng buffer; buffer trừ DUY NHẤT ở Bước 3) =
       FIXED/LOCKED effective occurrences + sleep window
       + ACTIVE study blocks bị user khóa tay (nếu có)
       + ACTIVE study blocks của các task KHÔNG thuộc tập tái lập lịch.
   - ACTIVE study blocks linh động của các task thuộc tập tái lập lịch: KHÔNG đưa vào busy cứng; đưa vào "re-schedulable set" để có thể dời (giữ nguyên nếu không xung đột/không bị ưu tiên cao hơn chiếm).
3. Build free slots = window \ immutable_busy; rồi mở rộng mỗi FIXED/LOCKED cần chuyển tiếp thêm buffer
   (event override > profile default, mặc định 15p) -> **free slots đã sạch buffer**.
   Buffer được TRỪ ĐÚNG 1 LẦN DUY NHẤT tại bước này (Bước 2 chỉ dựng busy thô; Bước 5b dùng trực tiếp slot_len).
   Break (10p) là nghỉ sau học liên tục, KHÔNG phải buffer. Giữ bất biến buffer 15p (TC-03).
4. Sort tasks: priority desc, deadline asc, estimated_minutes desc, created_at asc.
5. For each task in sorted order:
   a. remaining = estimated_minutes
   b. while remaining > 0:
      - pick next valid free slot (ưu tiên preferred window; đủ trước deadline; không tạo overlap)
      - usable = slot_len (buffer đã trừ ở Bước 3; chỉ kiểm tra deadline_at riêng nếu task sát hạn)
      - contiguous_before = tổng phút study block liền kề ngay trước slot.start trên timeline
        (xuyên mọi task, cùng ngày local); = 0 nếu bị ngắt bởi gap >= break_minutes
        hoặc buffer/FIXED/LOCKED/sleep boundary
      - allowed = max_continuous_study_minutes - contiguous_before
      - RESET CONTIGUOUS: nếu allowed < min_chunk_minutes (và remaining >= min_chunk_minutes):
          KHÔNG record CONFLICT, KHÔNG break vòng lặp -> chèn/yêu cầu break_minutes (10p, cắt khỏi slot nếu slot đủ)
          để set contiguous_before = 0 (allowed = max), rồi tiếp tục tìm vị trí sau break hoặc slot kế tiếp.
          (Tránh kẹt ca 0 < allowed < 30p.)
      - planned = min(remaining, allowed, usable)
      - BALANCED SPLIT: nếu (remaining - planned) > 0 VÀ (remaining - planned) < min_chunk_minutes
        (kích hoạt cả khi remaining <= max_continuous_study_minutes):
          thử planned' trong [min_chunk_minutes, min(allowed, usable)] sao cho (remaining - planned') >= min_chunk_minutes
          (vd 100p -> 60+40 hoặc 70+30; 70p với allowed=50p -> 40+30).
          Nếu slot hiện tại không có planned' hợp lệ: thử slot lớn hơn; nếu vẫn không được,
          gộp phần lẻ vào block kề hợp lệ (không vượt max) rồi mới cân nhắc CONFLICT.
      - if planned < min_chunk_minutes:
          nếu remaining < min_chunk_minutes: thử gộp vào block gần nhất hợp lệ;
          else: bỏ qua slot này, thử slot kế tiếp (KHÔNG vội record CONFLICT).
      - place DRAFT block (origin=ENGINE, is_manually_edited=false)
      - remaining -= planned
      - update free slots NGAY (cắt slot vừa dùng)
      - contiguous_after = contiguous_before + planned
      - CHỈ chèn break_minutes khi contiguous_after >= max_continuous_study_minutes
        (hoặc đã reset ở nhánh RESET CONTIGUOUS ở trên). Nếu kết thúc sớm vì hết slot thì KHÔNG chèn break thừa.
      - nếu next study block không liền kề (có gap >= break hoặc buffer/fixed/locked): contiguous tính lại động ở lần sau.
   c. Sau khi đã duyệt HẾT mọi free slot hợp lệ trước deadline mà remaining > 0:
      record CONFLICT(taskId, unscheduledMinutes=remaining, reason).
6. Run validators: no-overlap với FIXED/LOCKED, no-sleep-violation, deadline respected, min_chunk respected, daily load, sleep<6h.
7. Generate diff vs current ACTIVE version (add/move/remove-proposal/keep).
8. Generate explanations (rule template). Optionally enrich via IExplanationPort (timeout <10s, retry 1, fallback; chuẩn tạm Gate 2).
9. Return DraftSchedule + warnings + conflicts (KHÔNG lưu ACTIVE).
```

Độ phức tạp MVP: đủ cho số lượng task/slot nhỏ của sinh viên cá nhân (vài chục task, cửa sổ 7 ngày). Không cần tối ưu NP-hard ở GĐ1.

## 7) Quy trình an toàn bắt buộc

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Validating: User bấm "Đề xuất lịch tối ưu"
  Validating --> Error: Input/ràng buộc không hợp lệ
  Validating --> Solving: Input hợp lệ
  Solving --> DraftReady: Sinh draft + diff + warnings/conflicts
  Solving --> Unsolvable: Không còn slot hợp lệ
  DraftReady --> Preview: Hiển thị Cũ/Mới + Explainability
  Unsolvable --> Preview: Hiển thị conflict + lựa chọn cho user
  Preview --> Idle: Hủy bỏ (giữ lịch cũ)
  Preview --> Preview: Chỉnh sửa nhẹ trong draft (re-validate)
  Preview --> StaleCheck: User bấm "Xác nhận áp dụng"
  StaleCheck --> Confirmed: baseVersionId + planningRevision khớp
  StaleCheck --> Stale: lệch version/revision/input hash
  Stale --> PreviewBlocked: Giữ lịch mới nhất + báo stale
  PreviewBlocked --> Idle: User bấm "Tạo lại bản nháp mới"
  Confirmed --> Logged: Lưu version ACTIVE + Activity Log + Notification (idempotent)
  Logged --> Idle
  Logged --> RolledBack: User yêu cầu hoàn tác
  RolledBack --> Idle
  Error --> Idle: User sửa input
```

### Bước chi tiết

1. **Input**: nhận task + fixed/locked + profile (ownerId từ session).
2. **Validate**: kiểm tra trường bắt buộc; `estimated_minutes` parse strict, số nguyên **1..2400** phút (không thập phân/âm/chuỗi), > `max_task_minutes` (2400p) => **chặn cứng ở form** + gợi ý chia nhỏ (TC-07); `deadline_at <= now` => chặn (TC-05), deadline tương lai sát giờ vẫn hợp lệ để engine trả conflict (TC-06); không có 2 fixed event hiệu lực trùng nhau; timezone hợp lệ; sự kiện `end_time < start_time` hiểu là +1 ngày (TC-11).
3. **Solve Draft**: chạy engine, không đụng ACTIVE.
4. **Explain**: gắn lý do cho từng block/thay đổi.
5. **Preview Diff (Cũ/Mới)**: user xem trước. Draft mang `draftId`, `baseVersionId`, `basePlanningRevision` (hoặc expected input hash).
6. **Stale Draft Check (bắt buộc trước khi lưu):** khi user confirm, backend so sánh `expectedBaseVersionId` với version ACTIVE hiện tại của owner **và** `expectedPlanningRevision` (hoặc expected input hash) với `planning_state_revision`/hash dữ liệu nền hiện tại (task, calendar event, profile lập lịch). Nếu lệch bất kỳ điều kiện nào => trả `409 STALE_DRAFT`, không lưu.
7. **User Confirm + Idempotency:** chỉ khi không stale và cảnh báo đã được acknowledge. Request confirm mang `idempotencyKey` (unique theo ngữ cảnh confirm). Nếu request lặp cùng `draftId/idempotencyKey` và draft đã được áp dụng thành công trước đó, trả kết quả idempotent (không tạo thêm).
8. **Save Version (atomic):** trong một transaction, đánh dấu version mới ACTIVE, version cũ ARCHIVED (giữ để rollback), tăng `version_number`, ghi 1 `ACTIVITY_LOG`, tạo 1 `NOTIFICATION` (nếu cần). Bấm đúp không tạo bản ghi trùng.
9. **Rollback**: xem mục 8.3.

## 8) Xử lý trường hợp đặc biệt

### 8.1 Dời lịch do ca làm thay đổi (Quang)
- User cập nhật CalendarEvent (ca làm mới, FIXED/LOCKED).
- Engine đánh dấu các block DRAFT/ACTIVE tương lai bị chồng lấn là "cần dời".
- Chạy lại solve cho các task bị ảnh hưởng, giữ nguyên block không xung đột.
- Preview hiển thị: block nào giữ nguyên, block nào dời, lý do. User xác nhận mới lưu.

### 8.2 Xung đột không thể giải
- Engine trả `conflicts` với: `taskId`, `unscheduledMinutes`, `reason` (vd "Không còn slot trống trước deadline 2026-12-24 20:00").
- UI đưa lựa chọn hành động: **Dời việc ưu tiên thấp** (chạy lại draft), **Chỉnh deadline/thời lượng** (mở task). Checkbox xác nhận riêng: **"Tôi hiểu cảnh báo và vẫn muốn tiếp tục áp dụng bản nháp này"** (chỉ khi user chủ động tick).
- Không tự xóa task.

### 8.3 Hoàn tác (Rollback) an toàn

- **Chọn phiên bản đích cụ thể** (#10, #11...) trong Activity Log — KHÔNG dùng nút "Hoàn tác" mù tuần tự (tránh vòng lặp `v3 → v2 → v3`). Khi không còn bản gốc hợp lệ trước đó để khôi phục, nút khôi phục bị **vô hiệu hóa** kèm giải thích "Không còn phiên bản trước hợp lệ để khôi phục".
- Backend kiểm tra version đích thuộc ownerId.
- **Re-validate snapshot cũ với trạng thái hiện tại** (không chỉ FIXED/LOCKED):
  - `FIXED/LOCKED` hiện tại (user có thể đã thêm/sửa ca làm/khóa mới);
  - `TASK` hiện tại: task đã `DONE`/`ARCHIVED`/bị xóa → bỏ qua block tương ứng hoặc cảnh báo (không tự tạo lại việc đã xong);
  - cài đặt hiện hành: `sleep_start/end`, `default_buffer_minutes`.
- Nếu snapshot cũ **không xung đột**: tạo version ACTIVE mới từ snapshot, gắn `restored_from_version_id = version đích`, `trigger = ROLLBACK`, ghi log `ROLLBACK_SCHEDULE_VERSION`. UI hiển thị nhãn **"Khôi phục từ #..."**.
- Nếu snapshot cũ **xung đột**: **không ghi đè**. Tạo Draft khôi phục + cảnh báo, yêu cầu user xem preview và xác nhận phương án xử lý.
- Lịch hiện tại luôn được lưu lại trong history (append-only).

### 8.4 AI/LLM lỗi
- Engine vẫn chạy. Explanation dùng template rule-based.
- UI hiển thị draft + nhãn minh bạch: "Đề xuất tạm thời được tạo bằng quy tắc cơ bản do dịch vụ AI đang bận. Lịch hiện tại chưa bị thay đổi."
- Timeout LLM < 10s, retry 1 lần (chuẩn tạm Gate 2) rồi fallback.

### 8.5 Lỗi validate / timeout / stale
- Không lưu gì mới vào lịch ACTIVE.
- Giữ nguyên lịch cũ, hiển thị lỗi rõ ràng và hành động tiếp theo.
- Stale Draft: trả 409, thông báo "Bản nháp này đã cũ vì lịch hoặc dữ liệu nền đã thay đổi. Vui lòng tạo lại bản nháp mới."

### 8.6 Rate limit đề xuất lịch
- Nếu user bấm "Đề xuất lịch tối ưu" vượt giới hạn tần suất (debounce + rate limit, chuẩn tạm Gate 2: 20 lần/user/ngày), trả lỗi thân thiện, không chạy engine lặp vô ích.
