# Hướng dẫn cấu hình SePay cho PaymentModule

File này hướng dẫn các bước **thao tác tay trên dashboard SePay** (không phải code) để
`POST /payment/sepay-webhook` nhận được thông báo chuyển khoản thật. Nếu chỉ muốn chạy
demo/test hệ thống mà chưa có tài khoản ngân hàng doanh nghiệp/cá nhân sẵn sàng, xem thẳng
mục **5. Test không cần tài khoản SePay** - bạn có thể bỏ qua toàn bộ phần đăng ký bên dưới.

## 1. Tạo tài khoản SePay

1. Vào https://sepay.vn → **Đăng ký**. SePay miễn phí 500 giao dịch/tháng trong năm đầu, đủ
   dùng cho phạm vi khóa luận.
2. SePay có 2 môi trường tách biệt hoàn toàn (tài khoản, API key, webhook đều riêng):
   - **Production**: `my.sepay.vn` - theo dõi tài khoản ngân hàng thật, chuyển khoản thật.
   - **Sandbox**: `my.dev.sepay.vn` - mô phỏng giao dịch, không cần chuyển khoản thật, dùng để
     test luồng nạp tiền mà không tốn tiền/không cần tài khoản ngân hàng thật đứng tên bạn.
     Khuyến nghị: dùng **Sandbox** cho suốt quá trình phát triển, chỉ chuyển sang Production khi
     demo/bảo vệ khóa luận với giao dịch thật.

## 2. Liên kết tài khoản ngân hàng

1. Trong dashboard SePay (production hoặc sandbox tương ứng) → **Ngân hàng** → **Thêm tài khoản
   ngân hàng**.
2. Chọn ngân hàng, nhập số tài khoản, làm theo hướng dẫn liên kết (thường qua SMS Banking hoặc
   nhập mã OTP tùy ngân hàng). Ở môi trường sandbox, SePay cho phép tạo tài khoản giả lập không
   cần liên kết ngân hàng thật.
3. Sau khi liên kết thành công, ghi lại:
   - **Số tài khoản** → biến `SEPAY_BANK_ACCOUNT_NUMBER`
   - **Tên chủ tài khoản** (không dấu, in hoa) → biến `SEPAY_BANK_ACCOUNT_NAME`
   - **Mã BIN ngân hàng** (chuẩn NAPAS) → biến `SEPAY_BANK_BIN`. Một số mã BIN phổ biến:

     | Ngân hàng   | BIN    |
     | ----------- | ------ |
     | Vietcombank | 970436 |
     | MB Bank     | 970422 |
     | Techcombank | 970407 |
     | ACB         | 970416 |
     | VietinBank  | 970415 |
     | BIDV        | 970418 |
     | TPBank      | 970423 |

     Danh sách đầy đủ: https://api.vietqr.io/v2/banks

## 3. Tạo Webhook

1. Dashboard SePay → **Cấu hình** → **Webhooks** → **Thêm Webhook**.
2. Điền:
   - **URL nhận thông báo**: `https://<domain-public-của-bạn>/payment/sepay-webhook`.
     Khi chạy dev trên máy cá nhân (`localhost`), SePay không gọi được vào máy bạn - cần một
     tunnel công khai, ví dụ:
     ```bash
     ngrok http 3000
     # hoặc
     cloudflared tunnel --url http://localhost:3000
     ```
     rồi dùng URL public đó (`https://xxxx.ngrok-free.app/payment/sepay-webhook`).
   - **Phương thức xác thực**: chọn **API Key** (KHÔNG chọn "Không xác thực" - endpoint sẽ từ
     chối webhook không có API Key hợp lệ).
   - **Giá trị API Key**: tự sinh một chuỗi ngẫu nhiên đủ dài (vd `openssl rand -hex 32`), điền
     vào đây và copy lại giá trị này → biến `SEPAY_WEBHOOK_API_KEY`.
   - **Loại tài khoản áp dụng**: chọn tài khoản ngân hàng đã liên kết ở bước 2.
3. Lưu lại. SePay sẽ gửi request dạng:
   ```
   POST /payment/sepay-webhook
   Authorization: Apikey <SEPAY_WEBHOOK_API_KEY>
   Content-Type: application/json

   {
     "id": 92704,
     "gateway": "Vietcombank",
     "transactionDate": "2026-01-01 10:00:00",
     "accountNumber": "0123456789",
     "code": null,
     "content": "chuyen tien UP7K9QXZ2B",
     "transferType": "in",
     "transferAmount": 50000,
     "accumulated": 19077000,
     "subAccount": null,
     "referenceCode": "MBVCB.3278907146",
     "description": "Ngan hang ghi nhan giao dich"
   }
   ```

## 4. Điền biến môi trường

Trong `.env` (copy từ `.env.example`):

```
SEPAY_WEBHOOK_API_KEY=<API Key đã tạo ở mục 3>
SEPAY_BANK_ACCOUNT_NUMBER=<số tài khoản ở mục 2>
SEPAY_BANK_ACCOUNT_NAME=<tên chủ tài khoản, không dấu, in hoa>
SEPAY_BANK_BIN=<mã BIN ở mục 2>
SEPAY_SANDBOX_MODE=true   # true khi dùng my.dev.sepay.vn, false khi dùng my.sepay.vn thật
```

Khởi động lại app sau khi sửa `.env`.

## 5. Test không cần tài khoản SePay (khuyến nghị cho dev hằng ngày)

Không cần đăng ký SePay, không cần tunnel, không cần chuyển khoản thật. PaymentModule có sẵn
endpoint dev-only để giả lập chính xác hành vi webhook SePay:

```
POST /payment/dev/simulate-topup
Authorization: Bearer <access_token của user>
Content-Type: application/json

{ "referenceCode": "UP7K9QXZ2B" }
```

Luồng đầy đủ:

1. `POST /payment/topup { "amount": 50000 }` → nhận về `referenceCode` (vd `UP7K9QXZ2B`) và mã QR
   (bỏ qua QR, không cần quét).
2. `POST /payment/dev/simulate-topup { "referenceCode": "UP7K9QXZ2B" }` → server tự tạo một
   payload webhook giả lập với đúng `referenceCode` và số tiền của giao dịch PENDING đó, rồi
   chạy qua **đúng** hàm `PaymentService.handleSepayWebhook` mà webhook thật cũng dùng (không
   phải code giả lập riêng) - đảm bảo hành vi giống hệt production, kể cả cơ chế chống trùng lặp.
3. `GET /payment/wallet` → số dư đã được cộng.

Endpoint này tự chặn (trả `403`) khi `NODE_ENV=production`, nên không lo bị lạm dụng ở môi
trường thật.

Nếu muốn test cụ thể luồng webhook thật (headers, format payload) mà vẫn không cần SePay, có
thể tự gọi thẳng `POST /payment/sepay-webhook` bằng Postman/curl với `Authorization: Apikey
<SEPAY_WEBHOOK_API_KEY>` và payload theo đúng cấu trúc ở mục 3 - endpoint không phân biệt
webhook này đến từ SePay thật hay được gọi thủ công, miễn API Key đúng.

## 6. Test với giao dịch sandbox/thật của SePay

1. Đảm bảo webhook URL (mục 3) trỏ tới server đang chạy và có thể truy cập từ Internet.
2. Gọi `POST /payment/topup` để lấy `referenceCode` + mã QR.
3. Sandbox (`my.dev.sepay.vn`): vào dashboard sandbox → **Giao dịch** → **Tạo giao dịch giả
   lập**, nhập đúng số tiền và nội dung chuyển khoản = `referenceCode` vừa lấy được.
   Production: quét mã QR bằng app ngân hàng thật và chuyển khoản đúng số tiền hiển thị (nội
   dung chuyển khoản đã được nhúng sẵn trong QR, không cần gõ tay).
4. SePay gọi webhook về server → kiểm tra `GET /payment/wallet` để thấy số dư đã cộng.

## 7. Xử lý sự cố thường gặp

- **Webhook trả 401**: sai `SEPAY_WEBHOOK_API_KEY` giữa `.env` và dashboard SePay, hoặc thiếu
  header `Authorization`.
- **Webhook trả 200 nhưng số dư không đổi**: kiểm tra log `warn` của `PaymentService` - thường
  do nội dung chuyển khoản không chứa đúng `referenceCode`, hoặc số tiền chuyển khoản không khớp
  chính xác với số tiền đã yêu cầu nạp ở bước `POST /payment/topup`.
- **SePay không gọi được webhook**: URL chưa public (đang chạy `localhost` mà chưa mở tunnel),
  hoặc firewall/NAT chặn request đến.
