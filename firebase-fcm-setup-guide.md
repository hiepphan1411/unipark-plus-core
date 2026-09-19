# Hướng dẫn cấu hình Firebase Cloud Messaging (FCM) cho UniPark+

NotificationModule đẩy push notification qua **FCM HTTP v1** bằng `firebase-admin` SDK (xác thực
bằng service account JSON). Legacy FCM API (server key) đã bị Google gỡ hoàn toàn từ 6/2024 —
**không dùng**.

File này là hướng dẫn **thao tác trên Firebase Console** (không phải code). Ba kênh thông báo
của module hoạt động độc lập: thiếu cấu hình Firebase thì Backend vẫn chạy, chỉ **tắt kênh push**,
thông báo in-app (`GET /notifications`) và WebSocket vẫn bình thường.

> Trạng thái hiện tại của repo: đã có `firebase-service-account.json` ở thư mục gốc (project
> `unipark-plus`), đã thêm vào `.gitignore`, `.env` đã khai `GOOGLE_APPLICATION_CREDENTIALS`.
> Nếu bạn làm lại từ đầu hoặc key bị lộ thì theo các bước dưới đây.

---

## 1. Tạo project Firebase

1. Truy cập [console.firebase.google.com](https://console.firebase.google.com/).
2. Bấm **Add project** (hoặc "Thêm dự án").
3. Đặt tên: `UniPark-Plus` (hoặc tên bất kỳ dễ nhận biết).
4. Bước Google Analytics: **tắt đi** — push notification không cần, bật lên chỉ thêm bước cấu hình.
5. Bấm **Create project**, chờ vài giây.

## 2. Bật Cloud Messaging API (v1) — bắt buộc

1. Trong project vừa tạo, bấm biểu tượng **bánh răng** (⚙) cạnh "Project Overview" →
   **Project settings**.
2. Chọn tab **Cloud Messaging**.
3. Xác nhận mục **"Cloud Messaging API (V1)"** ở trạng thái **Enabled** (dấu tick xanh).
4. Nếu hiện "Disabled" → bấm link "Manage API in Google Cloud Console", bật API ở đó rồi quay lại.

**Lưu ý:** KHÔNG dùng "Server key" ở mục "Cloud Messaging API (Legacy)" — key này thuộc API cũ
đã bị gỡ, `firebase-admin` SDK không dùng nó.

## 3. Tạo Service Account JSON — file xác thực cho Backend

1. Vẫn trong **Project settings**, chọn tab **Service accounts**.
2. Phần "Firebase Admin SDK" — chọn ngôn ngữ **Node.js**.
3. Bấm **Generate new private key** → popup xác nhận → **Generate key**.
4. Trình duyệt tải về 1 file JSON (dạng `unipark-plus-firebase-adminsdk-xxxxx-xxxxxxxxxx.json`).

**File này chứa private key — xử lý cẩn thận:**

- Đổi tên thành `firebase-service-account.json`.
- Đặt ở thư mục gốc repo `unipark-plus-core/` (ngang hàng `package.json`).
- **Đã có trong `.gitignore`** (`firebase-service-account.json` + `*firebase-adminsdk*.json`) —
  không bao giờ commit, kể cả repo private.
- Nếu bị lộ: Firebase Console → Project settings → Service accounts → "Manage service account
  permissions" → xóa key cũ, tạo key mới.

## 4. Biến môi trường Backend

Đã có trong `.env` / `.env.example`:

```
GOOGLE_APPLICATION_CREDENTIALS=./firebase-service-account.json

NOTIFICATION_RETENTION_DAYS=90
NOTIFICATION_BALANCE_LOW_THRESHOLD=20000
```

`firebase-admin` tự đọc `GOOGLE_APPLICATION_CREDENTIALS` qua `credential.applicationDefault()` —
code không parse file JSON thủ công. Khi Backend khởi động, kiểm tra log:

```
[FcmService] Firebase Admin SDK đã khởi tạo (credential: ./firebase-service-account.json)
```

Nếu thấy dòng `WARN ... push notification bị tắt` thì đường dẫn sai hoặc file không tồn tại.

## 5. Thêm Firebase vào Mobile App (React Native / Expo)

Phần này **không thuộc Backend** (NotificationModule chỉ gửi push, không quan tâm client cài thế
nào) — ghi lại để biết trước bước tích hợp mobile:

1. Firebase Console → Project settings → tab **General** → mục "Your apps".
2. Bấm icon **Android** (🤖) → điền package name đúng (ví dụ `com.unipark.plus`) →
   "Register app".
3. Tải `google-services.json` → đặt vào `android/app/` của repo mobile.
4. Expo: cài `expo-notifications` + `@react-native-firebase/messaging`, cấu hình trong
   `app.json`/`app.config.js` theo tài liệu Expo.
5. App sẽ nhận được **FCM registration token** — chính là token gửi lên
   `POST /notifications/fcm-token`.

## 6. Test push trước khi tích hợp code

1. Firebase Console → mục **Messaging** (menu bên trái, dưới "Engage").
2. **Create your first campaign** → "Firebase Notification messages".
3. Điền title + body bất kỳ → **Send test message**.
4. Nhập FCM registration token của thiết bị test (lấy từ log mobile app sau bước 5) → **Test**.
5. Điện thoại nhận được notification → Firebase project + app đã cấu hình đúng.

## 7. Test từ Backend

```bash
# Đăng ký token (thay bằng token thật từ mobile app)
curl -X POST http://localhost:3000/notifications/fcm-token \
  -H "Authorization: Bearer <access-token>" \
  -H "Content-Type: application/json" \
  -d '{"fcmToken": "TOKEN_TU_MOBILE_APP", "deviceName": "Test device", "platform": "ANDROID"}'

# Gửi thông báo hệ thống (chỉ Admin)
curl -X POST http://localhost:3000/notifications/broadcast \
  -H "Authorization: Bearer <admin-access-token>" \
  -H "Content-Type: application/json" \
  -d '{"title": "Test thong bao", "body": "Day la thong bao thu tu Backend"}'

# Xem thông báo in-app + badge chưa đọc
curl http://localhost:3000/notifications?page=1&limit=20 \
  -H "Authorization: Bearer <access-token>"
```

Kiểm tra log Backend: mỗi push thành công ghi `userId`, token (đã che, chỉ 12 ký tự cuối) và
`messageId` do FCM trả về; push lỗi ghi kèm mã lỗi FCM.

WebSocket real-time: kết nối namespace `/ws/notification` kèm access token (`auth.token`,
query `?token=` hoặc header `Authorization`), lắng nghe event `notification:new` —
payload `{ notification, unreadCount }`.

## 8. Lỗi thường gặp

| Hiện tượng | Nguyên nhân | Cách khắc phục |
| --- | --- | --- |
| Log `Không tìm thấy service account JSON tại ...` | File không tồn tại tại đường dẫn trong env, hoặc `.env` chưa được load | Kiểm tra file đúng vị trí/đúng tên; `node -e "require('dotenv/config'); console.log(process.env.GOOGLE_APPLICATION_CREDENTIALS)"` |
| `Could not load the default credentials` | `GOOGLE_APPLICATION_CREDENTIALS` chưa được set khi SDK khởi tạo | Kiểm tra `.env` đã có biến này và app đọc `.env` (ConfigModule) |
| Push gửi thành công nhưng điện thoại không nhận | App chưa được cấp quyền notification, hoặc đang foreground mà chưa có handler | Kiểm tra quyền trên máy; mobile app cần handler cho cả foreground và background message |
| `messaging/registration-token-not-registered` | Token hết hạn hoặc app đã bị gỡ | Không phải lỗi — module tự xóa token đó khỏi `user_fcm_tokens` (xem log `Đã xóa N FCM token hết hạn`) |
| `messaging/invalid-argument` | Token sai định dạng, hoặc payload `data` chứa giá trị không phải string | Module **không** tự xóa token với mã này (payload sai sẽ làm xóa oan cả thiết bị hợp lệ) — kiểm tra lại token/payload rồi xử lý tay |
| `messaging/mismatched-credential` | Service account JSON không thuộc project Firebase mà mobile app đang dùng | Đối chiếu `project_id` trong file JSON với project ID trên Console — phải khớp |
| `PERMISSION_DENIED` | Service account thiếu quyền gửi FCM | Google Cloud Console → IAM → tìm service account email → thêm role "Firebase Cloud Messaging API Admin" |
