import { MigrationInterface, QueryRunner } from 'typeorm';

// Ghi lại phiên gửi xe được tính phí theo dòng bảng giá nào. Số tiền vẫn lưu riêng trong phiên,
// nên sửa giá về sau không làm sai lượt cũ; lượt đã ra trước migration này để trống.
export class AddParkingSessionPricingRule1770000000045 implements MigrationInterface {
  name = 'AddParkingSessionPricingRule1770000000045';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "parking_sessions" ADD COLUMN IF NOT EXISTS "pricing_rule_id" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "parking_sessions" ADD CONSTRAINT "FK_parking_sessions_pricing_rule"
       FOREIGN KEY ("pricing_rule_id") REFERENCES "pricing_rules"("id") ON DELETE SET NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "parking_sessions" DROP CONSTRAINT IF EXISTS "FK_parking_sessions_pricing_rule"`,
    );
    await queryRunner.query(
      `ALTER TABLE "parking_sessions" DROP COLUMN IF EXISTS "pricing_rule_id"`,
    );
  }
}
