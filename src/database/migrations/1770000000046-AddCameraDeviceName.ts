import { MigrationInterface, QueryRunner } from 'typeorm';

// Tên thiết bị (vd esp32-E4A8F0) cố định theo board, còn IP đổi mỗi lần bật hotspot - lưu tên để
// nút quét trên web tự tìm lại IP.
export class AddCameraDeviceName1770000000046 implements MigrationInterface {
  name = 'AddCameraDeviceName1770000000046';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "camera_configs" ADD COLUMN IF NOT EXISTS "device_name" character varying`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "camera_configs" DROP COLUMN IF EXISTS "device_name"`,
    );
  }
}
