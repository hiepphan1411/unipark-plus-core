import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * Phí phẳng mỗi lượt + phạt khi xe còn trong bãi lúc 0h:
 *  - pricing_rules.overnightPenalty (camelCase như các cột khác của bảng này, mặc định 15.000đ)
 *  - parking_sessions.overnight_penalty: khoản phạt đã tính ở lượt ra, tách khỏi phí lượt để
 *    lịch sử/biên nhận hiển thị riêng.
 * Dùng hasColumn vì dev DB bật synchronize có thể đã sinh sẵn cột.
 */
export class AddOvernightPenalty1770000000020 implements MigrationInterface {
  name = 'AddOvernightPenalty1770000000020';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (
      (await queryRunner.hasTable('pricing_rules')) &&
      !(await queryRunner.hasColumn('pricing_rules', 'overnightPenalty'))
    ) {
      await queryRunner.addColumn(
        'pricing_rules',
        new TableColumn({
          name: 'overnightPenalty',
          type: 'decimal',
          precision: 10,
          scale: 2,
          default: 15000,
        }),
      );
    }

    if (
      (await queryRunner.hasTable('parking_sessions')) &&
      !(await queryRunner.hasColumn('parking_sessions', 'overnight_penalty'))
    ) {
      await queryRunner.addColumn(
        'parking_sessions',
        new TableColumn({
          name: 'overnight_penalty',
          type: 'int',
          isNullable: true,
        }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('parking_sessions', 'overnight_penalty')) {
      await queryRunner.dropColumn('parking_sessions', 'overnight_penalty');
    }
    if (await queryRunner.hasColumn('pricing_rules', 'overnightPenalty')) {
      await queryRunner.dropColumn('pricing_rules', 'overnightPenalty');
    }
  }
}
