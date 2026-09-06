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

  MONGO_URI: Joi.string().uri().required(),

  REDIS_HOST: Joi.string().required(),
  REDIS_PORT: Joi.number().port().default(6379),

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

  TYPEORM_SYNC: Joi.boolean().truthy('true').falsy('false').default(false),

  // SePay — xem sepay-setup-guide.md để biết cách lấy các giá trị bên dưới.
  SEPAY_WEBHOOK_API_KEY: Joi.string().required(),
  SEPAY_BANK_ACCOUNT_NUMBER: Joi.string().required(),
  SEPAY_BANK_ACCOUNT_NAME: Joi.string().default('UNIPARK PLUS'),
  SEPAY_BANK_BIN: Joi.string().required(),
  SEPAY_SANDBOX_MODE: Joi.boolean().default(true),

  // SMTP - xem email-smtp-setup-guide.md
  SMTP_HOST: Joi.string().required(),
  SMTP_PORT: Joi.number().port().default(587),
  SMTP_USER: Joi.string().required(),
  SMTP_APP_PASSWORD: Joi.string().required(),
  SMTP_FROM_NAME: Joi.string().default('UniPark+'),

  // OTP (xác thực email, quên mật khẩu, thiết bị mới)
  OTP_HASH_SECRET: Joi.string().required(),
  OTP_EXPIRES_MINUTES: Joi.number().default(10),
  OTP_MAX_ATTEMPTS: Joi.number().default(5),
});
