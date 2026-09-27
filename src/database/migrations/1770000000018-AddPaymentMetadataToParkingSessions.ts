import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * ThÃªm metadata thanh toÃ¡n vÃ  thá»i lÆ°á»£ng vÃ o parking_sessions Ä‘á»ƒ mobile/web hiá»ƒn thá»‹
 * Ä‘Ãºng tráº¡ng thÃ¡i sau checkout. DÃ¹ng hasColumn Ä‘á»ƒ cháº¡y Ä‘Æ°á»£c cáº£ khi dev DB Ä‘Ã£
 * Ä‘Æ°á»£c TypeORM synchronize sinh sáºµn cá»™t.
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
