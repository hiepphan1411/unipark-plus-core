import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 1 thẻ RFID chỉ được 1 phiên gửi xe chưa kết thúc (checked_in / awaiting_payment). Code đã chặn
 * trước khi mở phiên, index này chặn nốt trường hợp 2 lượt quẹt song song cùng qua bước kiểm tra.
 * Partial index nên phiên đã checked_out và phiên khách vãng lai (card_uid NULL) không bị ảnh hưởng.
 *
 * Index không tạo được nếu DB còn sót nhiều phiên mở trên cùng 1 thẻ - phải đóng bớt trước (giữ
 * phiên mới nhất). Dùng IF NOT EXISTS vì dev bật synchronize có thể đã tạo sẵn từ @Index của entity.
 */
export class AddOneOpenSessionPerCardIndex1770000000022 implements MigrationInterface {
  name = 'AddOneOpenSessionPerCardIndex1770000000022';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('parking_sessions'))) {
      return;
    }
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_parking_sessions_open_card_uid" ` +
        `ON "parking_sessions" ("card_uid") ` +
        `WHERE card_uid IS NOT NULL AND status IN ('checked_in', 'awaiting_payment')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_parking_sessions_open_card_uid"`,
    );
  }
}
