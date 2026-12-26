# Triển khai production — EduMind

## 1. Rate limit & trusted proxy

Ứng dụng giới hạn tần suất đăng nhập (10 lần / 15 phút) và quên mật khẩu (5 lần / 15 phút) trong `src/shared/rate-limit.ts`.

### Hợp đồng reverse proxy

Chỉ bật header IP khi đáp ứng **đúng** kiến trúc sau:

- Có **một** reverse proxy tin cậy đứng trước ứng dụng (ví dụ nginx, Caddy, load balancer của platform).
- Proxy **append** IP peer thật vào **cuối** `X-Forwarded-For` (ví dụ nginx `proxy_add_x_forwarded_for`), không tin phần client tự gửi phía trước.
- **Không expose trực tiếp port của ứng dụng ra Internet** (chỉ bind loopback/mạng nội bộ, chặn bằng firewall/security group). Nếu client gọi thẳng được ứng dụng, client có thể tự gửi `X-Forwarded-For` giả và bỏ qua rate limit.
- Đặt `TRUST_PROXY=true` **chỉ khi** hai điều kiện trên được đảm bảo. Các giá trị khác và trạng thái bỏ trống đều tắt việc đọc mọi header IP.

Ứng dụng chỉ đọc phần tử **cuối cùng** của `X-Forwarded-For` sau khi tách dấu phẩy và chỉ chấp nhận khi `isIP` hợp lệ. `X-Real-IP` **không** được dùng.

### Khi không có IP tin cậy

- Nếu request có email tài khoản (login, forgot-password), rate limit dùng key theo **email đã chuẩn hóa** (`trim` + lowercase) và scope. Các tài khoản khác nhau có bucket riêng, không dùng chung bucket `unknown`.
- Production (`NODE_ENV=production`) mà không xác định được cả IP tin cậy lẫn email: từ chối an toàn bằng lỗi `500 RATE_LIMIT_CONFIG`, không rơi vào bucket toàn cục.
- Development/test không có IP và email: dùng bucket cục bộ theo scope cho tiện chạy local.
- Không ghi email hay IP vào log.

## 2. Giới hạn một Node.js process

Rate limiter hiện lưu bộ đếm trong bộ nhớ (Map) của **từng Node.js process**:

- Chỉ phù hợp khi chạy **một process** (`next start`, không cluster/PM2 nhiều worker, không serverless).
- Restart process sẽ xóa toàn bộ bộ đếm.
- Khi scale nhiều process/replica/serverless instance, mỗi instance có bộ đếm riêng nên giới hạn thực tế bị nhân lên và không đồng nhất.

Trước khi chạy nhiều instance, phải chuyển `assertRateLimit` sang **shared store** (ví dụ Redis hoặc PostgreSQL). MVP hiện không thêm Redis/PostgreSQL cho rate limit vì chưa có yêu cầu.
