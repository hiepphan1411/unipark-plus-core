import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Giám sát trật tự đậu xe: nhà xe → vùng giám sát (1 camera, lưới R×C ô ảo) → vi phạm.
 * Dev bật synchronize nên mỗi bảng kiểm tra hasTable trước khi tạo.
 */
export class CreateParkingMonitorTables1770000000028 implements MigrationInterface {
  name = 'CreateParkingMonitorTables1770000000028';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('parking_areas'))) {
      await queryRunner.query(`
        CREATE TABLE "parking_areas" (
          "id" uuid NOT NULL DEFAULT gen_random_uuid(),
          "code" varchar NOT NULL,
          "name" varchar NOT NULL,
          "description" text,
          "default_rules" jsonb,
          "is_active" boolean NOT NULL DEFAULT true,
          "created_at" TIMESTAMP NOT NULL DEFAULT now(),
          "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
          CONSTRAINT "PK_parking_areas" PRIMARY KEY ("id"),
          CONSTRAINT "UQ_parking_areas_code" UNIQUE ("code")
        )`);
    }

    if (!(await queryRunner.hasTable('parking_monitor_zones'))) {
      await queryRunner.query(`
        CREATE TABLE "parking_monitor_zones" (
          "id" uuid NOT NULL DEFAULT gen_random_uuid(),
          "area_id" uuid NOT NULL,
          "code" varchar NOT NULL,
          "name" varchar NOT NULL,
          "camera_id" uuid,
          "image_quad" jsonb,
          "length_cm" double precision NOT NULL DEFAULT 600,
          "depth_cm" double precision NOT NULL DEFAULT 200,
          "grid" jsonb NOT NULL,
          "vehicle_length_cm" double precision NOT NULL DEFAULT 190,
          "vehicle_width_cm" double precision NOT NULL DEFAULT 70,
          "camera_foot_cm" jsonb,
          "detector" varchar NOT NULL DEFAULT 'auto',
          "angle_gain" double precision NOT NULL DEFAULT 1,
          "rules" jsonb,
          "reference_image" text,
          "reference_captured_at" TIMESTAMP WITH TIME ZONE,
          "calibrated_at" TIMESTAMP WITH TIME ZONE,
          "drift_suggested_quad" jsonb,
          "drift_shift_px" double precision,
          "is_active" boolean NOT NULL DEFAULT true,
          "created_at" TIMESTAMP NOT NULL DEFAULT now(),
          "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
          CONSTRAINT "PK_parking_monitor_zones" PRIMARY KEY ("id"),
          CONSTRAINT "UQ_parking_monitor_zones_camera" UNIQUE ("camera_id"),
          CONSTRAINT "FK_parking_monitor_zones_area" FOREIGN KEY ("area_id")
            REFERENCES "parking_areas"("id") ON DELETE RESTRICT,
          CONSTRAINT "FK_parking_monitor_zones_camera" FOREIGN KEY ("camera_id")
            REFERENCES "camera_configs"("id") ON DELETE SET NULL
        )`);
      await queryRunner.query(
        `CREATE UNIQUE INDEX "UQ_parking_monitor_zones_area_code" ON "parking_monitor_zones" ("area_id", "code")`,
      );
    }

    if (!(await queryRunner.hasTable('parking_violations'))) {
      await queryRunner.query(`
        CREATE TABLE "parking_violations" (
          "id" uuid NOT NULL DEFAULT gen_random_uuid(),
          "zone_id" uuid NOT NULL,
          "track_id" varchar NOT NULL,
          "cell_index" integer,
          "grid_row" integer,
          "grid_col" integer,
          "status" varchar NOT NULL,
          "reason" varchar,
          "level" smallint,
          "metrics" jsonb NOT NULL,
          "parking_session_id" uuid,
          "vehicle_id" integer,
          "user_id" integer,
          "plate_text" varchar,
          "identify_confidence" double precision,
          "identify_candidates" jsonb,
          "forced_by_violation_id" uuid,
          "detected_at" TIMESTAMP WITH TIME ZONE NOT NULL,
          "warned_at" TIMESTAMP WITH TIME ZONE,
          "deadline_at" TIMESTAMP WITH TIME ZONE,
          "reminded_at" TIMESTAMP WITH TIME ZONE,
          "resolved_at" TIMESTAMP WITH TIME ZONE,
          "evidence_image" text,
          "evidence_birdseye" text,
          "final_image" text,
          "plate_image" text,
          "reputation_event_id" uuid,
          "complaint_id" uuid,
          "reviewed_by" integer,
          "note" text,
          "created_at" TIMESTAMP NOT NULL DEFAULT now(),
          "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
          CONSTRAINT "PK_parking_violations" PRIMARY KEY ("id"),
          CONSTRAINT "FK_parking_violations_zone" FOREIGN KEY ("zone_id")
            REFERENCES "parking_monitor_zones"("id") ON DELETE RESTRICT,
          CONSTRAINT "FK_parking_violations_user" FOREIGN KEY ("user_id")
            REFERENCES "users"("id") ON DELETE SET NULL
        )`);
      await queryRunner.query(
        `CREATE INDEX "IDX_parking_violations_zone_status" ON "parking_violations" ("zone_id", "status")`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_parking_violations_user_detected" ON "parking_violations" ("user_id", "detected_at")`,
      );
      await queryRunner.query(
        `CREATE UNIQUE INDEX "UQ_parking_violations_penalized_session" ON "parking_violations" ("parking_session_id")
         WHERE parking_session_id IS NOT NULL AND status = 'PENALIZED'`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "parking_violations"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "parking_monitor_zones"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "parking_areas"`);
  }
}
