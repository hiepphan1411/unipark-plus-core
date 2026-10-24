import {
  MigrationInterface,
  QueryRunner,
  Table,
  TableForeignKey,
  TableUnique,
} from 'typeorm';

/**
 * package_refund_requests: lịch sử hoàn tiền gói vào ví, mỗi lần mua gói chỉ hoàn thành công
 * một lần (unique user_package_id), ghi cùng DB transaction với dòng REFUND của ví.
 * Kiểm tra hasTable vì dev bật synchronize có thể đã sinh sẵn bảng.
 */
export class CreatePackageRefundTables1770000000027 implements MigrationInterface {
  name = 'CreatePackageRefundTables1770000000027';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('package_refund_requests')) {
      return;
    }

    await queryRunner.createTable(
      new Table({
        name: 'package_refund_requests',
        columns: [
          {
            name: 'id',
            type: 'int',
            isPrimary: true,
            isGenerated: true,
            generationStrategy: 'increment',
          },
          { name: 'user_package_id', type: 'int' },
          { name: 'user_id', type: 'int' },
          { name: 'amount', type: 'decimal', precision: 15, scale: 2 },
          { name: 'refund_method', type: 'varchar', default: "'WALLET'" },
          { name: 'status', type: 'varchar', default: "'COMPLETED'" },
          { name: 'transaction_id', type: 'int', isNullable: true },
          { name: 'requested_at', type: 'timestamptz', default: 'now()' },
          { name: 'processed_at', type: 'timestamptz' },
        ],
      }),
    );

    await queryRunner.createUniqueConstraint(
      'package_refund_requests',
      new TableUnique({
        name: 'UQ_package_refund_requests_user_package',
        columnNames: ['user_package_id'],
      }),
    );
    await queryRunner.createForeignKeys('package_refund_requests', [
      new TableForeignKey({
        columnNames: ['user_package_id'],
        referencedTableName: 'user_packages',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      }),
      new TableForeignKey({
        columnNames: ['user_id'],
        referencedTableName: 'users',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      }),
      new TableForeignKey({
        columnNames: ['transaction_id'],
        referencedTableName: 'transactions',
        referencedColumnNames: ['id'],
        onDelete: 'SET NULL',
      }),
    ]);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "package_refund_requests"`);
  }
}
