import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * Thêm metadata thanh toán và thời lượng vào parking_sessions để mobile/web hiển thị
 * đúng trạng thái sau checkout. Dùng hasColumn để chạy được cả khi dev DB đã
 * được TypeORM synchronize sinh sẵn cột.
 */
export class AddPaymentMetadataToParkingSessions1770000000018
  implements MigrationInterface
{
  name = 'AddPaymentMetadataToParkingSessions1770000000018';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('parking_sessions'))) {
      return;
    }

    if (!(await queryRunner.hasColumn('parking_sessions', 'checkout_payment_method'))) {
      await queryRunner.addColumn(
        'parking_sessions',
        new TableColumn({
          name: 'checkout_payment_method',
          type: 'varchar',
          isNullable: true,
        }),
      );
    }

    if (!(await queryRunner.hasColumn('parking_sessions', 'payment_transaction_id'))) {
      await queryRunner.addColumn(
        'parking_sessions',
        new TableColumn({
          name: 'payment_transaction_id',
          type: 'int',
          isNullable: true,
        }),
      );
    }

    if (!(await queryRunner.hasColumn('parking_sessions', 'duration_minutes'))) {
      await queryRunner.addColumn(
        'parking_sessions',
        new TableColumn({
          name: 'duration_minutes',
          type: 'int',
          isNullable: true,
        }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('parking_sessions'))) {
      return;
    }

    for (const column of [
      'duration_minutes',
      'payment_transaction_id',
      'checkout_payment_method',
    ]) {
      if (await queryRunner.hasColumn('parking_sessions', column)) {
        await queryRunner.dropColumn('parking_sessions', column);
      }
    }
  }
}
