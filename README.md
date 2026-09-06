# UniPark+ Core Service

Backend chính (`unipark-plus-core`) của hệ thống UniPark+ - quản lý bãi giữ xe thông minh ứng dụng AI Vision tại IUH.

Kiến trúc: **Modular Monolith** (NestJS, TypeScript strict mode) kết hợp một **AI Service** tách riêng (repo `unipark-plus-ai-service`, không thuộc phạm vi repo này).

> Đây là bước **scaffold** đầu tiên: cấu trúc project + wiring hạ tầng (Postgres, MongoDB, Redis, MQTT, Nginx). Business logic thật của từng module sẽ được triển khai ở các bước tiếp theo - xem các comment `// TODO:` trong code.

## 1. Yêu cầu hệ thống

- [Node.js](https://nodejs.org/) >= 20
- npm >= 10
- [Docker](https://www.docker.com/) + Docker Compose v2 (để chạy Postgres/MongoDB/Redis/Mosquitto/Nginx cục bộ)

## 2. Cách chạy

### 2.1. Khởi động hạ tầng bằng Docker Compose

```bash
cp .env.example .env
docker compose up -d
```

Lệnh trên khởi động 6 service: `core`, `nginx`, `postgres`, `mongo`, `redis`, `mosquitto`. Đợi tất cả healthcheck chuyển sang `healthy`:

```bash
docker compose ps
```

Sau khi `core` healthy, có thể gọi thử:

```bash
curl http://localhost:3000/health   # gọi thẳng core
curl http://localhost/health        # gọi qua Nginx (cổng 80) - kết quả phải giống hệt trên
```

Swagger UI (tài liệu API tương tác được, có nút **Authorize** để dán access token và test trực
tiếp): http://localhost:3000/api

### 2.2. Chạy app ở chế độ dev (ngoài Docker)

Nếu chỉ muốn chạy 5 service hạ tầng bằng Docker và chạy app trực tiếp trên máy (hot-reload nhanh hơn):

```bash
docker compose up -d postgres mongo redis mosquitto
npm install
cp .env.example .env   # sửa lại HOST/PORT nếu cần trỏ về localhost
npm run start:dev
```

Server lắng nghe tại `http://localhost:3000` (đọc từ biến `PORT` trong `.env`).

#### Setup nhanh bằng script npm

```bash
npm run initProject     # tạo .env (nếu chưa có), npm install, bật docker infra, tạo DB sạch
npm run start:dev
```

Các script hỗ trợ khác:

| Script | Tác dụng |
| --- | --- |
| `npm run env:setup` | Tạo `.env` từ `.env.example` nếu chưa tồn tại |
| `npm run setupDocker` | `docker compose up -d` cho postgres/mongo/redis/mosquitto + chờ Postgres sẵn sàng |
| `npm run docker:up` | Bật toàn bộ stack (kể cả `core`, `nginx`) |
| `npm run docker:down` | Tắt container, giữ lại volume (giữ data) |
| `npm run docker:down:clean` | Tắt container **và xóa volume** (mất sạch data Postgres/Mongo/Mosquitto) |
| `npm run db:reset` | Drop & tạo lại database Postgres (dùng khi TypeORM báo lỗi `synchronize` do đổi schema không tương thích với data cũ, ví dụ lỗi `column ... contains null values`) |
| `npm run resetProject` | `docker:down:clean` + `setupDocker` — làm sạch toàn bộ hạ tầng local, dùng khi môi trường dev bị hỏng nặng |

> Vì dev đang chạy TypeORM với `synchronize: true` (xem `src/database/postgres.module.ts`), mỗi khi entity thêm cột `NOT NULL` mới mà DB cũ đã có data, TypeORM sẽ báo lỗi tương tự lỗi trên. Chạy `npm run db:reset` rồi khởi động lại app là cách nhanh nhất để đồng bộ lại schema trên môi trường dev.

### 2.3. Test & lint

```bash
npm run test         # unit test
npm run test:e2e     # e2e test
npm run lint          # ESLint
npm run build          # build TypeScript -> dist/
```

## 3. Cấu trúc thư mục

```
unipark-plus-core/
├── src/
│   ├── main.ts                  # bootstrap: ValidationPipe, filter, interceptor
│   ├── app.module.ts             # root module, wiring toàn bộ hạ tầng + 6 module nghiệp vụ
│   ├── app.controller.ts         # GET /, GET /health
│   ├── app.service.ts            # health check logic (Postgres/Mongo/Redis/MQTT)
│   ├── config/
│   │   └── env.validation.ts     # Joi schema, fail-fast nếu thiếu biến môi trường
│   ├── common/                   # guard/interceptor/filter/decorator dùng chung
│   │   ├── guards/                (jwt-auth.guard.ts, roles.guard.ts - stub)
│   │   ├── interceptors/          (logging.interceptor.ts)
│   │   ├── filters/               (http-exception.filter.ts)
│   │   └── decorators/            (roles.decorator.ts)
│   ├── database/
│   │   ├── postgres.module.ts    # TypeORM, autoLoadEntities: true, synchronize: false
│   │   ├── mongo.module.ts       # Mongoose
│   │   └── redis.module.ts       # ioredis, provider token REDIS_CLIENT
│   ├── mqtt/
│   │   ├── mqtt.module.ts
│   │   └── mqtt.service.ts       # kết nối Mosquitto qua MQTT_BROKER_URL
│   └── modules/                  # 6 module nghiệp vụ, cấu trúc Nx-style
│       ├── auth/
│       ├── vehicle-checkin/
│       ├── payment/
│       ├── reputation/
│       ├── guest/
│       └── notification/
│           # mỗi module: feature/ (controller+service) · data-access/ (entity/schema+repository)
│           #             util/ (constants+mapper) · dto/ (class-validator DTO) · <module>.module.ts
├── test/
│   └── health.e2e-spec.ts
├── nginx/
│   └── default.conf              # reverse proxy -> core:3000
├── docker/
│   └── mosquitto.conf            # dev config, cho phép anonymous connect
├── Dockerfile                    # multi-stage build (node:20-alpine)
├── docker-compose.yml            # core, nginx, postgres, mongo, redis, mosquitto
├── .env.example
└── ...
```

Quy tắc phụ thuộc trong mỗi module: `feature/` được import `data-access/`, `util/`, `dto/`; `data-access/` không import ngược từ `feature/`; `util/` chỉ chứa pure function/constant; `dto/` độc lập với `feature/`/`data-access/`.

## 4. Danh sách endpoint hiện có

| Method | Endpoint                | Mô tả                                                |
| ------ | ----------------------- | ---------------------------------------------------- |
| GET    | `/`                     | Health "Hello World" mặc định của Nest               |
| GET    | `/health`               | Trạng thái kết nối Postgres / MongoDB / Redis / MQTT |
| GET    | `/auth/ping`            | `{ status: "ok", module: "auth" }`                   |
| GET    | `/vehicle-checkin/ping` | `{ status: "ok", module: "vehicle-checkin" }`        |
| GET    | `/payment/ping`         | `{ status: "ok", module: "payment" }`                |
| GET    | `/reputation/ping`      | `{ status: "ok", module: "reputation" }`             |
| GET    | `/guest/ping`           | `{ status: "ok", module: "guest" }`                  |
| GET    | `/notification/ping`    | `{ status: "ok", module: "notification" }`           |

### AuthModule (đăng ký/đăng nhập, OTP, thiết bị tin cậy)

| Method | Endpoint                            | Auth                     | Mô tả                                                                                                             |
| ------ | ----------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| POST   | `/auth/register`                    | Không                    | Đăng ký (STUDENT), gửi OTP xác thực email                                                                         |
| POST   | `/auth/verify-email`                | Không                    | Xác thực email bằng OTP                                                                                           |
| POST   | `/auth/resend-verification-otp`     | Không (rate limit 3/15p) | Gửi lại OTP xác thực email                                                                                        |
| POST   | `/auth/login`                       | Không                    | Đăng nhập - cần `deviceFingerprint`; thiết bị lạ trả `NEW_DEVICE_OTP_REQUIRED` kèm `loginSessionId` thay vì token |
| POST   | `/auth/login/verify-device-otp`     | Không (rate limit 5/15p) | Hoàn tất đăng nhập thiết bị mới bằng OTP, lưu thiết bị vào danh sách tin cậy                                      |
| POST   | `/auth/forgot-password`             | Không (rate limit 5/15p) | Gửi OTP quên mật khẩu - luôn trả cùng 1 thông báo dù email có tồn tại hay không                                   |
| POST   | `/auth/reset-password`              | Không                    | Đặt lại mật khẩu bằng OTP, thu hồi mọi phiên đăng nhập cũ                                                         |
| POST   | `/auth/change-password`             | JWT                      | Đổi mật khẩu khi đã đăng nhập, thu hồi các phiên khác                                                             |
| GET    | `/auth/trusted-devices`             | JWT                      | Danh sách thiết bị tin cậy của mình                                                                               |
| DELETE | `/auth/trusted-devices/:deviceId`   | JWT                      | Thu hồi 1 thiết bị tin cậy                                                                                        |
| POST   | `/auth/refresh`                     | Refresh token            | Xoay vòng refresh token (giữ nguyên)                                                                              |
| POST   | `/auth/logout` / `/auth/logout-all` | JWT                      | Đăng xuất 1 phiên / toàn bộ phiên (giữ nguyên)                                                                    |
| GET    | `/auth/me`                          | JWT                      | Thông tin cá nhân (giữ nguyên)                                                                                    |
| PATCH  | `/auth/users/:id/role`              | JWT (Admin)              | Đổi vai trò user (giữ nguyên)                                                                                     |

Client tự sinh `deviceFingerprint` (1 UUID) **một lần duy nhất** và lưu lại (SecureStore/mobile,
localStorage/web) - gửi kèm mỗi lần `/auth/login`. Hướng dẫn cấu hình SMTP để nhận được OTP:
xem [`email-smtp-setup-guide.md`](./email-smtp-setup-guide.md) (khuyến nghị dùng Mailtrap sandbox
khi phát triển).

### PaymentModule (ví điện tử + nạp tiền qua SePay)

| Method | Endpoint                                | Auth                                  | Mô tả                                                                                                                                         |
| ------ | --------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/payment/topup`                        | JWT (user)                            | Tạo yêu cầu nạp tiền, trả về mã VietQR + `referenceCode`                                                                                      |
| POST   | `/payment/sepay-webhook`                | API Key                               | Nhận xác nhận giao dịch chuyển khoản từ SePay                                                                                                 |
| POST   | `/payment/packages/:packageId/purchase` | JWT (user)                            | Mua gói tháng bằng số dư ví                                                                                                                   |
| GET    | `/payment/wallet`                       | JWT (user)                            | Xem số dư ví hiện tại                                                                                                                         |
| GET    | `/payment/transactions?page=&limit=`    | JWT (user)                            | Lịch sử giao dịch, phân trang, mới nhất trước                                                                                                 |
| POST   | `/payment/dev/simulate-topup`           | JWT (user)                            | **Dev-only** (403 nếu `NODE_ENV=production`): giả lập webhook SePay để test nạp tiền không cần chuyển khoản thật - xem `sepay-setup-guide.md` |
| WS     | `/ws/wallet` (namespace)                | JWT qua `auth.token`/`?token=`/header | Đẩy event `wallet:update` (số dư mới + giao dịch) ngay sau khi ví thay đổi                                                                    |

`PaymentService.deductFromWallet(userId, amount, sessionId)` được `VehicleCheckinModule` gọi
**nội bộ** (function call trong cùng process) lúc xe checkout - không qua SePay, vì tiền đã nằm
sẵn trong ví UniPark+ từ bước nạp tiền.

Hướng dẫn tạo tài khoản SePay, liên kết ngân hàng, tạo webhook, và luồng test không cần SePay
thật: xem [`sepay-setup-guide.md`](./sepay-setup-guide.md).

Ví dụ response `GET /health`:

```json
{
  "status": "ok",
  "info": {
    "postgres": { "status": "up" },
    "mongo": { "status": "up" },
    "redis": { "status": "up" },
    "mqtt": { "status": "up" }
  }
}
```

## 5. Biến môi trường

Xem đầy đủ trong [`.env.example`](./.env.example). File `.env` thật **không được commit** (đã có trong `.gitignore`). Ứng dụng sẽ fail-fast khi thiếu biến bắt buộc (xem `src/config/env.validation.ts`).

## 6. Ghi chú

- `synchronize: false` cho TypeORM ở mọi môi trường - thay đổi schema phải qua migration.
  Chạy `npm run migration:run` sau khi pull code có migration mới (vd `wallets`,
  `transactions`, `service_packages` cho PaymentModule).
- `MqttModule` chỉ được import trực tiếp bởi `VehicleCheckinModule` (giao tiếp thiết bị cổng: RFID/camera/barrier) và bởi `AppModule` (phục vụ health check).
- PaymentModule dùng `decimal.js` cho mọi phép cộng/trừ tiền tệ và `SELECT ... FOR UPDATE`
  (qua `QueryRunner` của TypeORM) khi trừ ví, để tránh sai số làm tròn và race condition.
- Webhook SePay xác thực bằng API Key so sánh hằng thời gian (`crypto.timingSafeEqual`), không
  cần JWT - xem `sepay-setup-guide.md` để cấu hình.
- OTP (xác thực email, quên mật khẩu, thiết bị mới) băm bằng HMAC-SHA256 trước khi lưu DB,
  không bao giờ lưu plaintext; khóa sau 5 lần nhập sai. `forgot-password`,
  `resend-verification-otp`, `login/verify-device-otp` có rate limit qua `@nestjs/throttler`.
- Tài khoản admin bootstrap (`AuthSeederService`) được đánh dấu `emailVerified=true` sẵn để
  đăng nhập được ngay từ đầu; tài khoản `master` (không phải định dạng email) sẽ không nhận
  được OTP thiết bị mới qua email nếu đăng nhập từ thiết bị chưa tin cậy - dùng
  `master@unipark.edu.vn` để test luồng đăng nhập đầy đủ.
