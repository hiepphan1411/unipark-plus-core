import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * checkin_sessions.payment_reference_code: mã tham chiếu QR SePay khi checkout khách vãng lai
 * (không có tài khoản/ví) - đối soát với webhook SePay qua confirmSepayPayment. Unique để
 * tránh 2 phiên trùng mã tham chiếu (dù xác suất trùng ngẫu nhiên với generateReferenceCode()
 * cực thấp).
 *
 * Dùng hasColumn để chạy được cả trên DB đã được TypeORM synchronize sinh sẵn cột.
 */
export class AddPaymentReferenceCodeToCheckinSessions1770000000014
  implements MigrationInterface
{
  name = 'AddPaymentReferenceCodeToCheckinSessions1770000000014';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('checkin_sessions'))) {
      return;
    }

    if (
      !(await queryRunner.hasColumn(
        'checkin_sessions',
        'payment_reference_code',
      ))
    ) {
      await queryRunner.addColumn(
        'checkin_sessions',
        new TableColumn({
          name: 'payment_reference_code',
          type: 'varchar',
          isNullable: true,
          isUnique: true,
        }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('checkin_sessions'))) return;
    if (
      await queryRunner.hasColumn('checkin_sessions', 'payment_reference_code')
    ) {
      await queryRunner.dropColumn(
        'checkin_sessions',
        'payment_reference_code',
      );
    }
  }
}
