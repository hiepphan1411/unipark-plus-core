import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * ReputationModule:
 * - reputation_events: sổ uy tín APPEND-ONLY, trigger chặn UPDATE/DELETE/TRUNCATE ở tầng DB
 * - reputation_complaints: khiếu nại của user + phiếu chờ bảo vệ duyệt do AI tạo
 * - users.reputation_point mặc định 100
 *
 * Idempotent vì dev bật synchronize: bảng/enum/index có thể đã được sinh sẵn
 */
export class CreateReputationTables1770000000012 implements MigrationInterface {
  name = 'CreateReputationTables1770000000012';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const pointColumn = (await queryRunner.hasColumn(
      'users',
      'reputation_point',
    ))
      ? 'reputation_point'
      : 'reputationPoint';
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "${pointColumn}" SET DEFAULT 100`,
    );

    // Bảng scaffold cũ khác schema - đổi tên giữ lại thay vì xóa, đúng tinh thần append-only
    if (
      (await queryRunner.hasTable('reputation_events')) &&
      !(await queryRunner.hasColumn('reputation_events', 'points_before'))
    ) {
      await queryRunner.query(
        `ALTER TABLE "reputation_events" RENAME TO "reputation_events_legacy"`,
      );
    }

    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "reputation_event_type" AS ENUM (
          'VIOLATION_MINOR', 'VIOLATION_MODERATE', 'VIOLATION_SEVERE',
          'FRAUD_SUSPECTED', 'CHECKIN_CLEAN', 'COMPLAINT_ACCEPTED'
        );
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "reputation_complaint_status" AS ENUM (
          'PENDING', 'ACCEPTED', 'REJECTED', 'ESCALATED'
        );
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "reputation_events" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" int NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
        "camera_id" uuid NULL REFERENCES "camera_configs"("id") ON DELETE RESTRICT,
        "event_type" "reputation_event_type" NOT NULL,
        "impact_points" int NOT NULL,
        "points_before" int NOT NULL,
        "points_after" int NOT NULL,
        "evidence_url" varchar NULL,
        "occurred_at" timestamptz NOT NULL DEFAULT now(),
        "handled_by" int NULL REFERENCES "users"("id") ON DELETE RESTRICT,
        "note" text NULL,
        "complaint_id" uuid NULL,
        CONSTRAINT "CHK_reputation_events_points_after_non_negative" CHECK ("points_after" >= 0)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_reputation_events_user_id_occurred_at"
        ON "reputation_events" ("user_id", "occurred_at")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "reputation_complaints" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" int NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
        "origin_event_id" uuid NOT NULL REFERENCES "reputation_events"("id") ON DELETE RESTRICT,
        "source" varchar NOT NULL DEFAULT 'USER',
        "reason" text NOT NULL,
        "attachment_url" varchar NULL,
        "status" "reputation_complaint_status" NOT NULL DEFAULT 'PENDING',
        "handled_by" int NULL REFERENCES "users"("id") ON DELETE RESTRICT,
        "result" text NULL,
        "submitted_at" timestamptz NOT NULL DEFAULT now(),
        "handled_at" timestamptz NULL
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_reputation_complaints_status_submitted_at"
        ON "reputation_complaints" ("status", "submitted_at")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_reputation_complaints_origin_event_id"
        ON "reputation_complaints" ("origin_event_id")
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_reputation_complaints_user_origin_event"
        ON "reputation_complaints" ("origin_event_id") WHERE "source" = 'USER'
    `);

    // FK vòng events -> complaints thêm sau khi cả 2 bảng tồn tại
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE "reputation_events"
          ADD CONSTRAINT "FK_reputation_events_complaint_id"
          FOREIGN KEY ("complaint_id") REFERENCES "reputation_complaints"("id") ON DELETE RESTRICT;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    `);

    // Chốt cuối: kể cả SQL thô hay tài khoản Admin DB cũng không sửa/xóa được sổ
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION reputation_events_append_only() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'reputation_events là append-only: không được % ', TG_OP;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_reputation_events_append_only" ON "reputation_events"`,
    );
    await queryRunner.query(`
      CREATE TRIGGER "trg_reputation_events_append_only"
        BEFORE UPDATE OR DELETE ON "reputation_events"
        FOR EACH ROW EXECUTE FUNCTION reputation_events_append_only()
    `);
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_reputation_events_no_truncate" ON "reputation_events"`,
    );
    await queryRunner.query(`
      CREATE TRIGGER "trg_reputation_events_no_truncate"
        BEFORE TRUNCATE ON "reputation_events"
        FOR EACH STATEMENT EXECUTE FUNCTION reputation_events_append_only()
    `);
  }

  // Chỉ gỡ trigger + default - không drop bảng sổ uy tín để tránh mất dữ liệu audit
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_reputation_events_no_truncate" ON "reputation_events"`,
    );
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_reputation_events_append_only" ON "reputation_events"`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS reputation_events_append_only()`,
    );
    const pointColumn = (await queryRunner.hasColumn(
      'users',
      'reputation_point',
    ))
      ? 'reputation_point'
      : 'reputationPoint';
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "${pointColumn}" SET DEFAULT 0`,
    );
  }
}
