import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().port().default(3000),

  POSTGRES_HOST: Joi.string().required(),
  POSTGRES_PORT: Joi.number().port().default(5432),
  POSTGRES_USER: Joi.string().required(),
  POSTGRES_PASSWORD: Joi.string().required(),
  POSTGRES_DB: Joi.string().required(),
  // Bat SSL khi Postgres la dich vu da deploy (vd Neon) - mac dinh false de khong anh huong
  // Postgres local/docker cu.
  POSTGRES_SSL: Joi.boolean().truthy('true').falsy('false').default(false),

  MONGO_URI: Joi.string().uri().required(),

  REDIS_HOST: Joi.string().required(),
  REDIS_PORT: Joi.number().port().default(6379),
  // Chi can khi Redis yeu cau AUTH (vd Redis Cloud) - Redis local thuong khong can.
  REDIS_USER: Joi.string().optional(),
  REDIS_PASSWORD: Joi.string().optional(),

  JWT_ACCESS_SECRET: Joi.string().required(),
  JWT_ACCESS_EXPIRES_IN: Joi.string().default('15m'),
  JWT_REFRESH_SECRET: Joi.string().required(),
  JWT_REFRESH_EXPIRES_IN: Joi.string().default('30d'),

  BCRYPT_SALT_ROUNDS: Joi.number().default(10),

  ACCESS_TOKEN_COOKIE_NAME: Joi.string().default('access_token'),
  REFRESH_TOKEN_COOKIE_NAME: Joi.string().default('refresh_token'),
  COOKIE_DOMAIN: Joi.string().allow('').optional(),

  CORS_ORIGIN: Joi.string().required(),

  MQTT_BROKER_URL: Joi.string().uri().required(),

  AI_SERVICE_URL: Joi.string().uri().required(),
  // Nguong tin cay toi thieu (0-1) de coi la nhan dien duoc bien so - xem log [AI] ... de tuning.
  AI_MIN_PLATE_CONFIDENCE: Joi.number().min(0).max(1).default(0.8),
  // So lan toi da tu dong goi lai AI service khi do tin cay chua dat nguong (dang ky xe qua anh o mobile).
  PLATE_RECOGNITION_MAX_RETRIES: Joi.number().integer().min(1).default(3),

  // Cau hinh gate cong vao (ESP32 fetch luc boot qua GET /vehicle-checkin/gate-config)
  GATE_DISTANCE_THRESHOLD_CM: Joi.number().default(15),
  GATE_BARRIER_SAFETY_TIMEOUT_MS: Joi.number().default(15000),
  GATE_WAIT_BACKEND_TIMEOUT_MS: Joi.number().default(30000),
  GATE_BARRIER_CLOSE_DELAY_MS: Joi.number().default(5000),

  TYPEORM_SYNC: Joi.boolean().truthy('true').falsy('false').default(false),

  // SePay — xem sepay-setup-guide.md để biết cách lấy các giá trị bên dưới.
  SEPAY_WEBHOOK_API_KEY: Joi.string().required(),
  SEPAY_BANK_ACCOUNT_NUMBER: Joi.string().required(),
  SEPAY_BANK_ACCOUNT_NAME: Joi.string().default('UNIPARK PLUS'),
  SEPAY_BANK_BIN: Joi.string().required(),
  SEPAY_SANDBOX_MODE: Joi.boolean().default(true),

  // Xác thực webhook nội bộ (AI Service -> /reputation/violation-webhook) qua header X-Internal-Key
  INTERNAL_API_KEY: Joi.string().required(),

  // SMTP - xem email-smtp-setup-guide.md
  SMTP_HOST: Joi.string().required(),
  SMTP_PORT: Joi.number().port().default(587),
  SMTP_USER: Joi.string().required(),
  SMTP_APP_PASSWORD: Joi.string().required(),
  SMTP_FROM_NAME: Joi.string().default('UniPark+'),

  // Firebase Cloud Messaging - xem firebase-fcm-setup-guide.md.
  // Optional: thiếu file service account thì app vẫn chạy, chỉ tắt kênh push (thông báo in-app
  // và WebSocket không bị ảnh hưởng) - nhờ vậy CI/máy dev chưa có key vẫn khởi động được.
  GOOGLE_APPLICATION_CREDENTIALS: Joi.string().optional(),

  // Notification
  NOTIFICATION_RETENTION_DAYS: Joi.number().min(1).default(90),
  NOTIFICATION_BALANCE_LOW_THRESHOLD: Joi.number().min(0).default(20000),

  // OTP (xác thực email, quên mật khẩu, thiết bị mới)
  OTP_HASH_SECRET: Joi.string().required(),
  OTP_EXPIRES_MINUTES: Joi.number().default(10),
  OTP_MAX_ATTEMPTS: Joi.number().default(5),
});
