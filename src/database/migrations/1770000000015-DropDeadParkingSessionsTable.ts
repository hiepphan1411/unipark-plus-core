import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Dọn 1 bảng chết: migration CreateParkingSessionsTable1770000000002 (đã xoá khỏi source, xem
 * migration rename ngay sau) từng thực sự chạy trên DB thật ở quá khứ, tạo ra bảng
 * `parking_sessions` với schema CŨ hoàn toàn khác thiết kế hiện tại (PK kiểu int, cột
 * camelCase: userId/entryPlate/...) - không entity nào trong code hiện tại trỏ tới bảng này,
 * xác nhận rỗng (0 dòng) trước khi viết migration này. Bảng này chặn việc đổi tên
 * `checkin_sessions` -> `parking_sessions` (tên đúng bản chất, xem migration kế tiếp) vì trùng
 * tên.
 *
 * Guard kỹ để chỉ drop ĐÚNG bảng chết đã xác nhận, không lỡ drop nhầm nếu sau này
 * `parking_sessions` đã tồn tại đúng nghĩa (schema mới, snake_case) qua đường khác: chỉ drop
 * khi bảng có cột `entryPlate` (camelCase) - dấu hiệu riêng của schema cũ, schema mới luôn dùng
 * `entry_plate` snake_case.
 */
export class DropDeadParkingSessionsTable1770000000015
  implements MigrationInterface
{
  name = 'DropDeadParkingSessionsTable1770000000015';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('parking_sessions'))) {
      return;
    }
    if (!(await queryRunner.hasColumn('parking_sessions', 'entryPlate'))) {
      // Không phải bảng chết schema cũ (không có cột camelCase đặc trưng) - không đụng vào.
      return;
    }

    const rows = await queryRunner.query(
      `SELECT COUNT(*) FROM "parking_sessions"`,
    );
    if (Number(rows[0].count) > 0) {
      throw new Error(
        'parking_sessions (schema cũ) không rỗng như dự kiến - dừng lại, kiểm tra tay thay vì tự động drop dữ liệu.',
      );
    }

    await queryRunner.dropTable('parking_sessions');
  }

  public async down(): Promise<void> {
    // Không khôi phục lại bảng chết đã xoá - không có dữ liệu để mất, và schema cũ không còn
    // được entity nào định nghĩa trong code hiện tại để tái tạo chính xác.
  }
}
