# Hướng dẫn cấu hình SMTP cho AuthModule (OTP email)

AuthModule gửi 5 loại email (OTP xác thực đăng ký, OTP quên mật khẩu, OTP thiết bị mới, xác
nhận đổi mật khẩu, cảnh báo đăng nhập thiết bị mới) qua SMTP thật (`@nestjs-modules/mailer` +
`nodemailer`). File này hướng dẫn lấy thông tin SMTP - không phải code.

## 1. Khuyến nghị cho dev hằng ngày: Mailtrap Sandbox (miễn phí, không gửi email thật)

Không cần tài khoản Gmail thật, không sợ spam vào hộp thư thật của ai trong lúc code/test:

1. Vào https://mailtrap.io → đăng ký miễn phí.
2. Vào **Email Testing → Inboxes → My Inbox** (inbox mặc định có sẵn).
3. Tab **SMTP Settings** → chọn **Show Credentials** → copy `Host`, `Port`, `Username`,
   `Password`.
4. Điền vào `.env`:
   ```
   SMTP_HOST=sandbox.smtp.mailtrap.io
   SMTP_PORT=2525
   SMTP_USER=<username Mailtrap>
   SMTP_APP_PASSWORD=<password Mailtrap>
   SMTP_FROM_NAME=UniPark+
   ```
5. Mọi email hệ thống gửi ra sẽ "mắc kẹt" trong inbox Mailtrap (không đến hộp thư thật) - mở
   trực tiếp trên web Mailtrap để đọc OTP, xem giao diện HTML render ra sao.

Đây là lựa chọn được khuyến nghị trong suốt quá trình phát triển - nhanh, không rủi ro, không
cần tài khoản Google.

## 2. Dùng Gmail thật (cho demo/bảo vệ khóa luận)

Gmail yêu cầu **App Password** (mật khẩu ứng dụng riêng, không phải mật khẩu đăng nhập Gmail),
chỉ khả dụng khi đã bật xác thực 2 bước:

1. Bật xác thực 2 bước: https://myaccount.google.com/security → **Xác minh 2 bước** → làm theo
   hướng dẫn (nếu chưa bật).
2. Tạo App Password: https://myaccount.google.com/apppasswords → chọn ứng dụng "Mail" (hoặc
   "Other" → đặt tên "UniPark+") → **Tạo**. Google hiển thị 1 mã 16 ký tự - copy lại (chỉ hiện
   1 lần duy nhất).
3. Điền vào `.env`:
   ```
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_USER=your-email@gmail.com
   SMTP_APP_PASSWORD=<mã 16 ký tự vừa tạo, không có dấu cách>
   SMTP_FROM_NAME=UniPark+
   ```

**Lưu ý**: KHÔNG dùng mật khẩu Gmail thật cho `SMTP_APP_PASSWORD` - Google sẽ từ chối kết nối
(`Application-specific password required`) nếu tài khoản đã bật 2FA.

## 3. Biến môi trường liên quan đến OTP

```
OTP_HASH_SECRET=<chuỗi ngẫu nhiên bất kỳ, càng dài càng tốt>   # dùng để HMAC-SHA256 OTP trước khi lưu DB
OTP_EXPIRES_MINUTES=10   # thời hạn hiệu lực 1 OTP
OTP_MAX_ATTEMPTS=5       # số lần nhập sai tối đa trước khi OTP bị khóa
```

`OTP_HASH_SECRET` có thể sinh nhanh bằng:

```bash
openssl rand -hex 32
```

## 4. Kiểm tra nhanh sau khi cấu hình

```bash
npm run start:dev
```

Gọi `POST /auth/register` với 1 email bất kỳ - nếu cấu hình đúng, log không báo lỗi
`Failed to send email` và (nếu dùng Mailtrap) email xuất hiện gần như ngay lập tức trong inbox
Mailtrap; nếu dùng Gmail thật, email tới hộp thư `SMTP_USER` đã cấu hình (email được gửi TỪ
chính địa chỉ đó, xem `defaults.from` trong `auth.module.ts`).

## 5. Xử lý sự cố thường gặp

- **`ECONNREFUSED` / timeout khi gọi register/login**: sai `SMTP_HOST`/`SMTP_PORT`, hoặc mạng
  chặn cổng SMTP (một số mạng trường học/công ty chặn port 587/2525 ra ngoài - thử mạng khác
  hoặc dùng Mailtrap qua port 2525 thay vì Gmail 587).
- **Gmail báo `Invalid login`**: đang dùng mật khẩu Gmail thật thay vì App Password, hoặc chưa
  bật xác thực 2 bước (App Password chỉ xuất hiện sau khi bật 2FA).
- **Không thấy email nhưng API vẫn trả về thành công**: kiểm tra lại đúng inbox Mailtrap (mỗi
  project Mailtrap có inbox riêng), hoặc kiểm tra thư mục Spam nếu dùng Gmail thật.
