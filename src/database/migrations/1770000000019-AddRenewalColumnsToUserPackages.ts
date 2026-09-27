import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * Cộng dồn + tự gia hạn gói tháng:
 *  - starts_at: gói mua khi còn gói cũ bắt đầu từ hạn của gói cũ (không chồng thời gian).
 *  - auto_renew: hết hạn thì cron tự mua lại từ ví, mặc định bật.
 *  - auto_renew_handled_at: cron đã xử lý lần hết hạn này - không gia hạn/báo lặp.
 * Dùng hasColumn vì dev DB bật synchronize có thể đã sinh sẵn cột.
 */
export class AddRenewalColumnsToUserPackages1770000000019 implements MigrationInterface {
  name = 'AddRenewalColumnsToUserPackages1770000000019';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('user_packages'))) {
      return;
    }

    if (!(await queryRunner.hasColumn('user_packages', 'starts_at'))) {
      await queryRunner.addColumn(
        'user_packages',
        new TableColumn({
          name: 'starts_at',
          type: 'timestamptz',
          isNullable: true,
        }),
      );
      // Bản ghi cũ được tính từ lúc mua (đúng với cách tính trước đây)
      await queryRunner.query(
        `UPDATE "user_packages" SET "starts_at" = "purchased_at" WHERE "starts_at" IS NULL`,
      );
    }

    if (!(await queryRunner.hasColumn('user_packages', 'auto_renew'))) {
      await queryRunner.addColumn(
        'user_packages',
        new TableColumn({ name: 'auto_renew', type: 'boolean', default: true }),
      );
    }

    if (
      !(await queryRunner.hasColumn('user_packages', 'auto_renew_handled_at'))
    ) {
      await queryRunner.addColumn(
        'user_packages',
        new TableColumn({
          name: 'auto_renew_handled_at',
          type: 'timestamptz',
          isNullable: true,
        }),
      );
      // Gói đã hết hạn từ trước khi có tính năng này: coi như đã xử lý, tránh cron gia hạn
      // hàng loạt những gói người dùng đã bỏ từ lâu ngay lần chạy đầu.
      await queryRunner.query(
        `UPDATE "user_packages" SET "auto_renew_handled_at" = NOW() WHERE "expires_at" <= NOW()`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('user_packages'))) {
      return;
    }
    for (const column of ['auto_renew_handled_at', 'auto_renew', 'starts_at']) {
      if (await queryRunner.hasColumn('user_packages', column)) {
        await queryRunner.dropColumn('user_packages', column);
      }
    }
  }
}
