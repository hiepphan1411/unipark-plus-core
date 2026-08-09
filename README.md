# UniPark+ Core Service

Backend chính (`unipark-plus-core`) của hệ thống UniPark+ — quản lý bãi giữ xe thông minh ứng dụng AI Vision tại IUH.

Kiến trúc: **Modular Monolith** (NestJS, TypeScript strict mode) kết hợp một **AI Service** tách riêng (repo `unipark-plus-ai-service`, không thuộc phạm vi repo này).

> Đây là bước **scaffold** đầu tiên: cấu trúc project + wiring hạ tầng (Postgres, MongoDB, Redis, MQTT, Nginx). Business logic thật của từng module sẽ được triển khai ở các bước tiếp theo — xem các comment `// TODO:` trong code.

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
curl http://localhost/health        # gọi qua Nginx (cổng 80) — kết quả phải giống hệt trên
```

### 2.2. Chạy app ở chế độ dev (ngoài Docker)

Nếu chỉ muốn chạy 5 service hạ tầng bằng Docker và chạy app trực tiếp trên máy (hot-reload nhanh hơn):

```bash
docker compose up -d postgres mongo redis mosquitto
npm install
cp .env.example .env   # sửa lại HOST/PORT nếu cần trỏ về localhost
npm run start:dev
```

Server lắng nghe tại `http://localhost:3000` (đọc từ biến `PORT` trong `.env`).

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
│   │   ├── guards/                (jwt-auth.guard.ts, roles.guard.ts — stub)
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
| ------ | ------------------------ | ------------------------------------------------------ |
| GET    | `/`                      | Health "Hello World" mặc định của Nest                 |
| GET    | `/health`                | Trạng thái kết nối Postgres / MongoDB / Redis / MQTT   |
| GET    | `/auth/ping`             | `{ status: "ok", module: "auth" }`                      |
| GET    | `/vehicle-checkin/ping`  | `{ status: "ok", module: "vehicle-checkin" }`           |
| GET    | `/payment/ping`          | `{ status: "ok", module: "payment" }`                   |
| GET    | `/reputation/ping`       | `{ status: "ok", module: "reputation" }`                |
| GET    | `/guest/ping`            | `{ status: "ok", module: "guest" }`                     |
| GET    | `/notification/ping`     | `{ status: "ok", module: "notification" }`              |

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

- `synchronize: false` cho TypeORM ở mọi môi trường — thay đổi schema phải qua migration (chưa triển khai ở bước này).
- `JwtAuthGuard` / `RolesGuard` hiện là stub pass-through, chưa xác thực thật — xem `// TODO:` trong `src/common/guards/`.
- `MqttModule` chỉ được import trực tiếp bởi `VehicleCheckinModule` (giao tiếp thiết bị cổng: RFID/camera/barrier) và bởi `AppModule` (phục vụ health check).
