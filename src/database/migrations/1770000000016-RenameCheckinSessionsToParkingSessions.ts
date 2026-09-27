import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Đổi tên bảng checkin_sessions -> parking_sessions cho đúng bản chất: bảng này lưu toàn bộ
 * vòng đời 1 lượt gửi xe (entry_time/entry_plate/entry_image LẪN exit_time/exit_plate/
 * exit_image/fee_charged/payment_reference_code), không chỉ riêng lúc check-in. Chỉ đổi tên
 * bảng, không đổi cấu trúc cột nào. Chạy SAU migration
 * DropDeadParkingSessionsTable1770000000015 (dọn bảng chết trùng tên trước).
 *
 * QUAN TRỌNG: `.env` hiện tại (kể cả DB Neon dùng chung) đang bật `synchronize: true`
 * (`postgres.module.ts`/`data-source.ts`: bật khi `NODE_ENV !== 'production'`). Synchronize
 * KHÔNG tự đổi tên bảng khi tên trong `@Entity(...)` đổi - nó sẽ tạo bảng `parking_sessions`
 * MỚI RỖNG khớp entity hiện tại. Vì vậy bắt buộc chạy `npm run migration:run` (migration này)
 * TRƯỚC khi khởi động lại backend sau khi pull code đã đổi entity, nếu không dữ liệu thật trong
 * `checkin_sessions` sẽ bị mồ côi.
 */
export class RenameCheckinSessionsToParkingSessions1770000000016
  implements MigrationInterface
{
  name = 'RenameCheckinSessionsToParkingSessions1770000000016';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const hasOldTable = await queryRunner.hasTable('checkin_sessions');
    const hasNewTable = await queryRunner.hasTable('parking_sessions');
    if (hasOldTable && !hasNewTable) {
      await queryRunner.renameTable('checkin_sessions', 'parking_sessions');
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const hasNewTable = await queryRunner.hasTable('parking_sessions');
    const hasOldTable = await queryRunner.hasTable('checkin_sessions');
    if (hasNewTable && !hasOldTable) {
      await queryRunner.renameTable('parking_sessions', 'checkin_sessions');
    }
  }
}
