import { MigrationInterface, QueryRunner, Table } from 'typeorm';

type EnvDataType = 'string' | 'number' | 'boolean' | 'url' | 'secret';

interface SystemParameterSeed {
  tag: string;
  defaultValue: string;
  description: string;
  module: string;
  dataType: EnvDataType;
  isMulti?: boolean;
  isVisible?: boolean;
  isConfigWeb?: boolean;
}

const SECRET_TAGS = new Set([
  'POSTGRES_PASSWORD',
  'REDIS_PASSWORD',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'SEPAY_WEBHOOK_API_KEY',
  'SMTP_APP_PASSWORD',
  'OTP_HASH_SECRET',
  'INTERNAL_API_KEY',
  'GOOGLE_APPLICATION_CREDENTIALS',
]);

const SYSTEM_PARAMETER_SEEDS: SystemParameterSeed[] = [
  {
    tag: 'NODE_ENV',
    defaultValue: 'development',
    description: 'Node runtime environment.',
    module: 'app',
    dataType: 'string',
  },
  {
    tag: 'PORT',
    defaultValue: '3000',
    description: 'HTTP port used by the NestJS API.',
    module: 'app',
    dataType: 'number',
  },
  {
    tag: 'POSTGRES_HOST',
    defaultValue: '',
    description: 'PostgreSQL host.',
    module: 'database',
    dataType: 'string',
    isConfigWeb: false,
  },
  {
    tag: 'POSTGRES_PORT',
    defaultValue: '5432',
    description: 'PostgreSQL port.',
    module: 'database',
    dataType: 'number',
    isConfigWeb: false,
  },
  {
    tag: 'POSTGRES_USER',
    defaultValue: '',
    description: 'PostgreSQL username.',
    module: 'database',
    dataType: 'string',
    isConfigWeb: false,
  },
  {
    tag: 'POSTGRES_PASSWORD',
    defaultValue: '',
    description: 'PostgreSQL password.',
    module: 'database',
    dataType: 'secret',
  },
  {
    tag: 'POSTGRES_DB',
    defaultValue: 'neondb',
    description: 'PostgreSQL database name.',
    module: 'database',
    dataType: 'string',
    isConfigWeb: false,
  },
  {
    tag: 'POSTGRES_SSL',
    defaultValue: 'true',
    description: 'Whether PostgreSQL SSL is enabled.',
    module: 'database',
    dataType: 'boolean',
    isConfigWeb: false,
  },
  {
    tag: 'TYPEORM_SYNC',
    defaultValue: 'false',
    description: 'Whether TypeORM synchronize is enabled.',
    module: 'database',
    dataType: 'boolean',
    isConfigWeb: false,
  },
  {
    tag: 'MONGO_URI',
    defaultValue: 'mongodb+srv:',
    description: 'MongoDB connection string.',
    module: 'database',
    dataType: 'secret',
  },
  {
    tag: 'REDIS_HOST',
    defaultValue: '',
    description: 'Redis host.',
    module: 'cache',
    dataType: 'string',
    isConfigWeb: false,
  },
  {
    tag: 'REDIS_PORT',
    defaultValue: '6379',
    description: 'Redis port.',
    module: 'cache',
    dataType: 'number',
    isConfigWeb: false,
  },
  {
    tag: 'REDIS_USER',
    defaultValue: 'default',
    description: 'Redis username.',
    module: 'cache',
    dataType: 'string',
    isConfigWeb: false,
  },
  {
    tag: 'REDIS_PASSWORD',
    defaultValue: '',
    description: 'Redis password.',
    module: 'cache',
    dataType: 'secret',
  },
  {
    tag: 'JWT_ACCESS_SECRET',
    defaultValue: '',
    description: 'JWT access token signing secret.',
    module: 'auth',
    dataType: 'secret',
  },
  {
    tag: 'JWT_ACCESS_EXPIRES_IN',
    defaultValue: '15m',
    description: 'JWT access token lifetime.',
    module: 'auth',
    dataType: 'string',
  },
  {
    tag: 'JWT_REFRESH_SECRET',
    defaultValue: '',
    description: 'JWT refresh token signing secret.',
    module: 'auth',
    dataType: 'secret',
  },
  {
    tag: 'JWT_REFRESH_EXPIRES_IN',
    defaultValue: '30d',
    description: 'JWT refresh token lifetime.',
    module: 'auth',
    dataType: 'string',
  },
  {
    tag: 'BCRYPT_SALT_ROUNDS',
    defaultValue: '10',
    description: 'Bcrypt salt rounds for password hashing.',
    module: 'auth',
    dataType: 'number',
  },
  {
    tag: 'ACCESS_TOKEN_COOKIE_NAME',
    defaultValue: 'access_token',
    description: 'Access token cookie name.',
    module: 'auth',
    dataType: 'string',
  },
  {
    tag: 'REFRESH_TOKEN_COOKIE_NAME',
    defaultValue: 'refresh_token',
    description: 'Refresh token cookie name.',
    module: 'auth',
    dataType: 'string',
  },
  {
    tag: 'COOKIE_DOMAIN',
    defaultValue: 'localhost',
    description: 'Cookie domain used for auth cookies.',
    module: 'auth',
    dataType: 'string',
  },
  {
    tag: 'OTP_HASH_SECRET',
    defaultValue: 'unipark-plus-otp-secret',
    description: 'Secret used to hash OTP values.',
    module: 'auth',
    dataType: 'secret',
  },
  {
    tag: 'OTP_EXPIRES_MINUTES',
    defaultValue: '10',
    description: 'OTP expiration time in minutes.',
    module: 'auth',
    dataType: 'number',
  },
  {
    tag: 'OTP_MAX_ATTEMPTS',
    defaultValue: '5',
    description: 'Maximum OTP verification attempts.',
    module: 'auth',
    dataType: 'number',
  },
  {
    tag: 'CORS_ORIGIN',
    defaultValue: 'http://localhost:5173,http://localhost:5174,http://localhost:8081,*',
    description: 'Allowed CORS origins.',
    module: 'app',
    dataType: 'string',
    isMulti: true,
  },
  {
    tag: 'MQTT_BROKER_URL',
    defaultValue: 'mqtt://localhost:1883',
    description: 'MQTT broker URL.',
    module: 'mqtt',
    dataType: 'url',
  },
  {
    tag: 'AI_SERVICE_URL',
    defaultValue: 'http://localhost:8000',
    description: 'AI service base URL.',
    module: 'ai',
    dataType: 'url',
  },
  {
    tag: 'AI_MIN_PLATE_CONFIDENCE',
    defaultValue: '0.8',
    description: 'Minimum plate recognition confidence.',
    module: 'ai',
    dataType: 'number',
  },
  {
    tag: 'PLATE_RECOGNITION_MAX_RETRIES',
    defaultValue: '3',
    description: 'Maximum automatic plate recognition retries.',
    module: 'ai',
    dataType: 'number',
  },
  {
    tag: 'GATE_DISTANCE_THRESHOLD_CM',
    defaultValue: '15',
    description: 'Gate distance threshold in centimeters.',
    module: 'gate',
    dataType: 'number',
  },
  {
    tag: 'GATE_BARRIER_SAFETY_TIMEOUT_MS',
    defaultValue: '15000',
    description: 'Gate barrier safety timeout in milliseconds.',
    module: 'gate',
    dataType: 'number',
  },
  {
    tag: 'GATE_WAIT_BACKEND_TIMEOUT_MS',
    defaultValue: '30000',
    description: 'Gate wait-for-backend timeout in milliseconds.',
    module: 'gate',
    dataType: 'number',
  },
  {
    tag: 'GATE_BARRIER_CLOSE_DELAY_MS',
    defaultValue: '5000',
    description: 'Gate barrier close delay in milliseconds.',
    module: 'gate',
    dataType: 'number',
  },
  {
    tag: 'ENTRY_CAMERA_CAPTURE_URL',
    defaultValue: 'http://192.168.1.23/capture',
    description: 'Entry camera capture URL.',
    module: 'gate',
    dataType: 'url',
  },
  {
    tag: 'SEPAY_WEBHOOK_API_KEY',
    defaultValue: '',
    description: 'SePay webhook API key.',
    module: 'payment',
    dataType: 'secret',
  },
  {
    tag: 'SEPAY_BANK_ACCOUNT_NUMBER',
    defaultValue: '',
    description: 'SePay bank account number.',
    module: 'payment',
    dataType: 'string',
  },
  {
    tag: 'SEPAY_BANK_ACCOUNT_NAME',
    defaultValue: 'UNIPARK PLUS',
    description: 'SePay bank account name.',
    module: 'payment',
    dataType: 'string',
  },
  {
    tag: 'SEPAY_BANK_BIN',
    defaultValue: '',
    description: 'SePay bank BIN.',
    module: 'payment',
    dataType: 'string',
  },
  {
    tag: 'SEPAY_SANDBOX_MODE',
    defaultValue: 'true',
    description: 'Whether SePay sandbox mode is enabled.',
    module: 'payment',
    dataType: 'boolean',
  },
  {
    tag: 'SMTP_HOST',
    defaultValue: '',
    description: 'SMTP host.',
    module: 'mail',
    dataType: 'string',
  },
  {
    tag: 'SMTP_PORT',
    defaultValue: '587',
    description: 'SMTP port.',
    module: 'mail',
    dataType: 'number',
  },
  {
    tag: 'SMTP_USER',
    defaultValue: '',
    description: 'SMTP username or from address.',
    module: 'mail',
    dataType: 'string',
  },
  {
    tag: 'SMTP_APP_PASSWORD',
    defaultValue: '',
    description: 'SMTP app password.',
    module: 'mail',
    dataType: 'secret',
  },
  {
    tag: 'SMTP_FROM_NAME',
    defaultValue: 'UniPark+',
    description: 'SMTP sender display name.',
    module: 'mail',
    dataType: 'string',
  },
  {
    tag: 'GOOGLE_APPLICATION_CREDENTIALS',
    defaultValue: './firebase-service-account.json',
    description: 'Firebase service account credentials path.',
    module: 'notification',
    dataType: 'secret',
  },
  {
    tag: 'NOTIFICATION_RETENTION_DAYS',
    defaultValue: '90',
    description: 'Notification retention period in days.',
    module: 'notification',
    dataType: 'number',
  },
  {
    tag: 'NOTIFICATION_BALANCE_LOW_THRESHOLD',
    defaultValue: '20000',
    description: 'Low balance notification threshold.',
    module: 'notification',
    dataType: 'number',
  },
  {
    tag: 'INTERNAL_API_KEY',
    defaultValue: 'changeme-internal-key',
    description: 'Internal service API key.',
    module: 'security',
    dataType: 'secret',
  },
];

export class CreateSystemParameters1770000000021
  implements MigrationInterface
{
  name = 'CreateSystemParameters1770000000021';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('system_parameters'))) {
      await queryRunner.createTable(
        new Table({
          name: 'system_parameters',
          columns: [
            {
              name: 'id',
              type: 'int',
              isPrimary: true,
              isGenerated: true,
              generationStrategy: 'increment',
            },
            {
              name: 'tag',
              type: 'varchar',
              length: '100',
              isNullable: false,
            },
            {
              name: 'value',
              type: 'text',
              isNullable: false,
            },
            {
              name: 'description',
              type: 'text',
              isNullable: true,
            },
            {
              name: 'is_visible',
              type: 'boolean',
              default: true,
            },
            {
              name: 'created_by',
              type: 'int',
              isNullable: true,
            },
            {
              name: 'created_at',
              type: 'timestamptz',
              default: 'now()',
            },
            {
              name: 'updated_by',
              type: 'int',
              isNullable: true,
            },
            {
              name: 'updated_at',
              type: 'timestamptz',
              isNullable: true,
            },
            {
              name: 'module',
              type: 'varchar',
              length: '50',
              isNullable: true,
            },
            {
              name: 'data_type',
              type: 'varchar',
              length: '30',
              isNullable: false,
            },
            {
              name: 'is_multi',
              type: 'boolean',
              default: false,
            },
            {
              name: 'default_value',
              type: 'text',
              isNullable: false,
            },
            {
              name: 'sort_order',
              type: 'int',
              default: 0,
            },
            {
              name: 'is_config_web',
              type: 'boolean',
              default: true,
            },
            {
              name: 'is_deleted',
              type: 'boolean',
              default: false,
            },
            {
              name: 'deleted_at',
              type: 'timestamptz',
              isNullable: true,
            },
            {
              name: 'deleted_by',
              type: 'int',
              isNullable: true,
            },
          ],
        }),
      );
    }

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_system_parameters_tag_active"
      ON "system_parameters" ("tag")
      WHERE "is_deleted" = false
    `);

    for (const [index, seed] of SYSTEM_PARAMETER_SEEDS.entries()) {
      await this.insertSeedIfMissing(queryRunner, seed, index + 1);
    }
  }

  private async insertSeedIfMissing(
    queryRunner: QueryRunner,
    seed: SystemParameterSeed,
    sortOrder: number,
  ): Promise<void> {
    const isSecret = SECRET_TAGS.has(seed.tag) || seed.dataType === 'secret';
    const isVisible = seed.isVisible ?? !isSecret;
    const isConfigWeb = seed.isConfigWeb ?? !isSecret;
    const defaultValue = seed.defaultValue;
    const value = process.env[seed.tag] ?? defaultValue;

    await queryRunner.query(
      `
      INSERT INTO "system_parameters" (
        "tag",
        "value",
        "description",
        "is_visible",
        "created_by",
        "created_at",
        "updated_by",
        "updated_at",
        "module",
        "data_type",
        "is_multi",
        "default_value",
        "sort_order",
        "is_config_web",
        "is_deleted",
        "deleted_at",
        "deleted_by"
      )
      SELECT
        $1::varchar, $2, $3, $4, NULL, now(), NULL, NULL, $5, $6, $7, $8, $9, $10, false, NULL, NULL
      WHERE NOT EXISTS (
        SELECT 1 FROM "system_parameters"
        -- $1 dùng 2 lần (cột SELECT + so với "tag" varchar): không ép kiểu thì Postgres suy ra
        -- text ở chỗ đầu, varchar ở chỗ sau -> lỗi 42P08 "inconsistent types deduced"
        WHERE "tag" = $1::varchar AND "is_deleted" = false
      )
      `,
      [
        seed.tag,
        value,
        seed.description,
        isVisible,
        seed.module,
        seed.dataType,
        seed.isMulti ?? false,
        defaultValue,
        sortOrder,
        isConfigWeb,
      ],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_system_parameters_tag_active"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "system_parameters"`);
  }
}
