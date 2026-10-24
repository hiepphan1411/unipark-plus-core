import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * refunded_at: thời điểm gói được hoàn vào ví - từ lúc này gói không còn được tính là
 * "còn hiệu lực" (khác cancelled_at của luồng hủy gói hoàn theo tỉ lệ).
 * Dùng hasColumn vì dev DB bật synchronize có thể đã sinh sẵn cột.
 */
export class AddRefundedAtToUserPackages1770000000026 implements MigrationInterface {
  name = 'AddRefundedAtToUserPackages1770000000026';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('user_packages'))) {
      return;
    }
    if (!(await queryRunner.hasColumn('user_packages', 'refunded_at'))) {
      await queryRunner.addColumn(
        'user_packages',
        new TableColumn({
          name: 'refunded_at',
          type: 'timestamptz',
          isNullable: true,
        }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('user_packages', 'refunded_at')) {
      await queryRunner.dropColumn('user_packages', 'refunded_at');
    }
  }
}
