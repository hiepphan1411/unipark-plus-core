import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bảng cho các màn quản trị:
 * - system_settings: cấu hình hệ thống key-value (giá gửi xe, sức chứa, điểm uy tín ban đầu...)
 * - rfid_card_history: nhật ký gán/thu hồi thẻ RFID
 * - guard_shifts: lịch trực bảo vệ
 * - service_packages: thêm đối tượng áp dụng + mô tả
 *
 * Idempotent vì dev bật synchronize
 */
export class CreateAdminTables1770000000013 implements MigrationInterface {
  name = 'CreateAdminTables1770000000013';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "system_settings" (
        "key" varchar(100) PRIMARY KEY,
        "value" jsonb NOT NULL,
        "updated_by" int NULL,
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "rfid_card_history" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "card_uid" varchar NOT NULL,
        "user_id" int NULL REFERENCES "users"("id") ON DELETE SET NULL,
        "action" varchar NOT NULL,
        "actor_id" int NULL REFERENCES "users"("id") ON DELETE SET NULL,
        "note" text NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_rfid_card_history_card_uid_created_at"
        ON "rfid_card_history" ("card_uid", "created_at")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "guard_shifts" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "guard_id" int NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "shift_date" date NOT NULL,
        "start_time" varchar(5) NOT NULL,
        "end_time" varchar(5) NOT NULL,
        "location" varchar NULL,
        "kind" varchar NOT NULL DEFAULT 'REGULAR',
        "note" text NULL,
        "created_by" int NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_guard_shifts_date" ON "guard_shifts" ("shift_date")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_guard_shifts_guard_date" ON "guard_shifts" ("guard_id", "shift_date")`,
    );

    if (!(await queryRunner.hasColumn('service_packages', 'target_role'))) {
      await queryRunner.query(
        `ALTER TABLE "service_packages" ADD "target_role" varchar NOT NULL DEFAULT 'all'`,
      );
    }
    if (!(await queryRunner.hasColumn('service_packages', 'description'))) {
      await queryRunner.query(
        `ALTER TABLE "service_packages" ADD "description" text NULL`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "service_packages" DROP COLUMN IF EXISTS "description"`,
    );
    await queryRunner.query(
      `ALTER TABLE "service_packages" DROP COLUMN IF EXISTS "target_role"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "guard_shifts"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "rfid_card_history"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "system_settings"`);
  }
}
