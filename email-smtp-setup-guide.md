# Hướng dẫn cấu hình gửi email thật (SMTP) cho UniPark+

AuthModule gửi 5 loại email qua SMTP thật (`@nestjs-modules/mailer` + `nodemailer`):

| Email | Khi nào gửi | Luồng mobile dùng nó |
| --- | --- | --- |
| OTP xác thực email | `POST /auth/registration/start` | Đăng ký – bước 2 |
| OTP quên mật khẩu | `POST /auth/password-reset/send-otp` | Quên mật khẩu – bước 3 |
| OTP thiết bị mới | `POST /auth/login` từ máy lạ | Đăng nhập trên máy mới |
| Xác nhận đổi mật khẩu | sau khi đặt lại / đổi mật khẩu | Quên mật khẩu – bước 4 |
| Cảnh báo đăng nhập thiết bị mới | sau khi xác thực OTP thiết bị | Đăng nhập trên máy mới |

**Không gửi được email = không đăng ký và không quên mật khẩu được.** Vì vậy hãy cấu hình
xong phần này trước khi chạy thử app mobile.

---

## 1. Dùng Gmail thật (khuyến nghị cho demo / bảo vệ khoá luận)

Gmail **không nhận mật khẩu đăng nhập thường** cho SMTP. Phải tạo **App Password** (mật khẩu
ứng dụng 16 ký tự), và App Password chỉ xuất hiện sau khi đã bật xác minh 2 bước.

### Bước 1 – Bật xác minh 2 bước

1. Mở <https://myaccount.google.com/security>
2. Mục **Cách bạn đăng nhập vào Google → Xác minh 2 bước** → **Bắt đầu**
3. Làm theo hướng dẫn (thêm số điện thoại hoặc Google Authenticator) cho tới khi trạng thái
   hiển thị **Đang bật**

### Bước 2 – Tạo App Password

1. Mở <https://myaccount.google.com/apppasswords>
   (nếu trang báo không khả dụng nghĩa là bước 1 chưa xong)
2. Ô **Tên ứng dụng** gõ `UniPark+` → **Tạo**
3. Google hiện một mã 16 ký tự dạng `abcd efgh ijkl mnop` – **copy ngay**, mã chỉ hiện một
   lần duy nhất
4. **Bỏ hết dấu cách** khi dán vào `.env`: `abcdefghijklmnop`

### Bước 3 – Điền vào `.env`

Mở file `.env` ở thư mục `unipark-plus-core`, sửa khối SMTP thành:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=email-that-cua-ban@gmail.com
SMTP_APP_PASSWORD=abcdefghijklmnop
SMTP_FROM_NAME=UniPark+
```

Lưu ý:

- `SMTP_USER` phải đúng tài khoản Gmail vừa tạo App Password. Người nhận sẽ thấy thư gửi từ
  chính địa chỉ này (xem `defaults.from` trong `src/modules/auth/auth.module.ts`).
- Không commit `.env` lên git (đã có trong `.gitignore`).
- Gmail miễn phí giới hạn khoảng **500 email/ngày** – thừa sức cho demo và chạy thử.

### Bước 4 – Kiểm tra ngay, không cần chạy server

```bash
npm run mail:test
# hoặc gửi tới địa chỉ khác để kiểm tra thư tới hộp thư người dùng thật:
npm run mail:test -- ban-cua-toi@gmail.com
```

Kết quả mong đợi:

```
[mail:test] Kết nối smtp.gmail.com:587 bằng tài khoản ...
[mail:test] Xác thực SMTP thành công.
[mail:test] Đã gửi tới ... (messageId: ...)
```

Nếu báo lỗi, xem mục 4 bên dưới.

### Bước 5 – Kiểm tra bằng luồng thật

```bash
npm run start:dev
```

Trên app mobile: **Đăng ký → nhập thông tin → Gửi mã xác thực**. Email OTP phải tới trong vài
giây. Log server không được có dòng `Failed to send email`.

---

## 2. Dùng Mailtrap sandbox (khi code hằng ngày, không muốn gửi thư thật)

Mailtrap giữ toàn bộ email lại trong một hộp thư ảo – không email nào ra ngoài internet, rất
hợp lúc test đi test lại luồng OTP.

1. Đăng ký miễn phí tại <https://mailtrap.io>
2. **Email Testing → Inboxes → My Inbox → SMTP Settings → Show Credentials**
3. Điền vào `.env`:

```env
SMTP_HOST=sandbox.smtp.mailtrap.io
SMTP_PORT=2525
SMTP_USER=<username Mailtrap>
SMTP_APP_PASSWORD=<password Mailtrap>
SMTP_FROM_NAME=UniPark+
```

Mọi OTP sẽ nằm trong inbox trên web Mailtrap. **Người dùng thật không nhận được gì** – nên khi
demo hoặc cho người khác dùng thử thì phải đổi lại sang Gmail ở mục 1.

---

## 3. Biến môi trường liên quan tới OTP

```env
OTP_HASH_SECRET=<chuỗi ngẫu nhiên dài>   # HMAC-SHA256 mã OTP trước khi lưu DB
OTP_EXPIRES_MINUTES=10                   # thời hạn hiệu lực của 1 mã
OTP_MAX_ATTEMPTS=5                       # nhập sai quá số này thì mã bị khoá
```

Sinh nhanh `OTP_HASH_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Đổi `OTP_HASH_SECRET` sẽ làm **mọi OTP đang chờ trở thành không hợp lệ** (vì hash cũ không
khớp) – tránh đổi khi đang demo.

---

## 4. Xử lý sự cố

| Triệu chứng | Nguyên nhân thường gặp | Cách xử lý |
| --- | --- | --- |
| `Invalid login: 535-5.7.8 Username and Password not accepted` | Đang dùng mật khẩu Gmail thật, hoặc App Password còn dấu cách | Tạo lại App Password, dán liền không dấu cách |
| Trang App Passwords "không khả dụng" | Chưa bật xác minh 2 bước | Làm lại mục 1 bước 1 |
| `ECONNREFUSED` / treo rồi timeout | Mạng chặn cổng 587 (hay gặp ở mạng trường/công ty) | Đổi mạng (4G điện thoại), hoặc dùng Mailtrap cổng 2525 |
| `self signed certificate in certificate chain` | Phần mềm diệt virus chặn TLS | Tắt tính năng quét SSL/TLS của phần mềm đó |
| API trả thành công nhưng không thấy thư | Thư vào Spam, hoặc đang trỏ Mailtrap chứ không phải Gmail | Kiểm tra Spam; kiểm tra lại `SMTP_HOST` trong `.env` |
| `Không thể gửi email, vui lòng thử lại sau` (lỗi 500 từ API) | SMTP sai cấu hình | Chạy `npm run mail:test` để thấy lỗi gốc |

---

## 5. Ghi chú khi đưa lên môi trường thật

- Gmail cá nhân phù hợp cho demo và khoá luận. Nếu triển khai thật cho toàn trường, nên đổi
  sang dịch vụ gửi thư chuyên dụng (SendGrid, Amazon SES, Mailgun) để không bị giới hạn
  500 thư/ngày và để email không bị đánh dấu spam.
- Cấu hình trong `auth.module.ts` đã tách khỏi code nghiệp vụ: đổi nhà cung cấp chỉ cần sửa 5
  biến `SMTP_*` trong `.env`, không phải sửa dòng code nào.
