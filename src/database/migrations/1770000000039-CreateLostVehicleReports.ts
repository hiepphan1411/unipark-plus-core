import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Báo mất xe: vụ việc + dòng thời gian. Dev bật synchronize nên mọi lệnh đều IF NOT EXISTS.
 * Dòng thời gian append-only như nhật ký can thiệp cổng (038).
 */
export class CreateLostVehicleReports1770000000039 implements MigrationInterface {
  name = 'CreateLostVehicleReports1770000000039';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "lost_vehicle_reports" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "code" varchar(16) NOT NULL UNIQUE,
        "vehicle_id" int NOT NULL,
        "plate" varchar(20) NOT NULL,
        "owner_user_id" int NULL,
        "reporter_user_id" int NULL,
        "reporter_name" varchar(120) NULL,
        "reporter_phone" varchar(20) NULL,
        "description" text NOT NULL,
        "session_id" uuid NULL,
        "session_state" varchar(16) NOT NULL,
        "hold_active" boolean NOT NULL DEFAULT false,
        "status" varchar(20) NOT NULL,
        "assigned_to" int NULL,
        "assigned_name" varchar(120) NULL,
        "resolution" text NULL,
        "resolved_by" int NULL,
        "resolved_at" timestamptz NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_lost_vehicle_reports_session_hold"
        ON "lost_vehicle_reports" ("session_id", "hold_active")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_lost_vehicle_reports_status"
        ON "lost_vehicle_reports" ("status")
    `);
    // Mỗi xe chỉ một vụ đang mở - chặn cả khi hai người bấm báo cùng lúc
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_lost_vehicle_reports_open_vehicle"
        ON "lost_vehicle_reports" ("vehicle_id")
        WHERE "status" IN ('OPEN', 'INVESTIGATING')
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "lost_vehicle_report_events" (
        "id" bigserial PRIMARY KEY,
        "report_id" uuid NOT NULL REFERENCES "lost_vehicle_reports"("id") ON DELETE RESTRICT,
        "action" varchar(30) NOT NULL,
        "actor_user_id" int NULL,
        "actor_name" varchar(120) NULL,
        "note" text NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_lost_vehicle_report_events_report"
        ON "lost_vehicle_report_events" ("report_id")
    `);
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION lost_vehicle_report_events_append_only() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'lost_vehicle_report_events là append-only: không được %', TG_OP;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_lost_vehicle_report_events_append_only" ON "lost_vehicle_report_events"`,
    );
    await queryRunner.query(`
      CREATE TRIGGER "trg_lost_vehicle_report_events_append_only"
        BEFORE UPDATE OR DELETE ON "lost_vehicle_report_events"
        FOR EACH ROW EXECUTE FUNCTION lost_vehicle_report_events_append_only()
    `);
  }

  // Không drop bảng - đây là hồ sơ vụ việc
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_lost_vehicle_report_events_append_only" ON "lost_vehicle_report_events"`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS lost_vehicle_report_events_append_only()`,
    );
  }
}
