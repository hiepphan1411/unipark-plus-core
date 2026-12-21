import { MigrationInterface, QueryRunner } from 'typeorm';

// Bảng incidents không còn nơi nào ghi vào (can thiệp ở cổng ghi vào gate_audit_logs, báo mất xe
// ghi vào lost_vehicle_reports, lần đọc biển lỗi đếm trong Redis) nên bỏ cùng module security
export class DropIncidentsTable1770000000044 implements MigrationInterface {
  name = 'DropIncidentsTable1770000000044';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "incidents"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "incidents" (
        "id" SERIAL NOT NULL,
        "level" character varying(50) NOT NULL,
        "type" character varying(50),
        "description" character varying(255) NOT NULL,
        "plate" character varying(50),
        "slot" character varying(50),
        "status" character varying(50) NOT NULL DEFAULT 'pending',
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_ccb34c01719889017e2246469f9" PRIMARY KEY ("id")
      )`,
    );
  }
}
