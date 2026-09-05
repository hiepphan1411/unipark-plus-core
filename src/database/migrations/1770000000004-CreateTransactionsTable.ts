import { MigrationInterface, QueryRunner, Table } from 'typeorm';

export class CreateTransactionsTable1770000000004 implements MigrationInterface {
  name = 'CreateTransactionsTable1770000000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'transactions',
        columns: [
          {
            name: 'id',
            type: 'int',
            isPrimary: true,
            isGenerated: true,
            generationStrategy: 'increment',
          },
          { name: 'walletId', type: 'int' },
          { name: 'amount', type: 'decimal', precision: 15, scale: 2 },
          { name: 'type', type: 'varchar' },
          { name: 'status', type: 'varchar', default: `'PENDING'` },
          {
            name: 'referenceCode',
            type: 'varchar',
            isNullable: true,
            isUnique: true,
          },
          {
            name: 'sepayTransactionId',
            type: 'bigint',
            isNullable: true,
            isUnique: true,
          },
          { name: 'sepayRawPayload', type: 'jsonb', isNullable: true },
          { name: 'createdAt', type: 'timestamptz', default: 'now()' },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('transactions');
  }
}
