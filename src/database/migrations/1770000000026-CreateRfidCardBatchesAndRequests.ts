import {
  MigrationInterface,
  QueryRunner,
  Table,
  TableColumn,
  TableForeignKey,
} from 'typeorm';

/**
 * Tự quản lý thẻ RFID trên app + cấp thẻ theo đợt:
 *  - rfid_cards: locked_at (chủ thẻ tự khoá), lost_at (báo mất), issued_at (ngày cấp cho chủ hiện tại).
 *  - rfid_card_batches: đợt đăng ký thẻ do quản trị mở (khung thời gian, số suất, nơi nhận).
 *  - rfid_card_requests: yêu cầu cấp thẻ của từng tài khoản trong một đợt.
 * Kiểm tra hasTable/hasColumn và IF NOT EXISTS vì dev bật synchronize có thể đã sinh sẵn.
 */
export class CreateRfidCardBatchesAndRequests1770000000026 implements MigrationInterface {
  name = 'CreateRfidCardBatchesAndRequests1770000000026';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('rfid_cards')) {
      for (const name of ['locked_at', 'lost_at', 'issued_at']) {
        if (!(await queryRunner.hasColumn('rfid_cards', name))) {
          await queryRunner.addColumn(
            'rfid_cards',
            new TableColumn({ name, type: 'timestamptz', isNullable: true }),
          );
        }
      }
    }

    if (!(await queryRunner.hasTable('rfid_card_batches'))) {
      await queryRunner.createTable(
        new Table({
          name: 'rfid_card_batches',
          columns: [
            {
              name: 'id',
              type: 'uuid',
              isPrimary: true,
              isGenerated: true,
              generationStrategy: 'uuid',
            },
            { name: 'name', type: 'varchar', length: '120' },
            { name: 'description', type: 'text', isNullable: true },
            { name: 'registration_start_at', type: 'timestamptz' },
            { name: 'registration_end_at', type: 'timestamptz' },
            { name: 'capacity', type: 'int', isNullable: true },
            { name: 'pickup_info', type: 'text', isNullable: true },
            { name: 'closed_at', type: 'timestamptz', isNullable: true },
            { name: 'created_by', type: 'int', isNullable: true },
            { name: 'created_at', type: 'timestamptz', default: 'now()' },
            { name: 'updated_at', type: 'timestamptz', default: 'now()' },
          ],
          foreignKeys: [
            new TableForeignKey({
              columnNames: ['created_by'],
              referencedTableName: 'users',
              referencedColumnNames: ['id'],
              onDelete: 'SET NULL',
            }),
          ],
        }),
        true,
      );
    }
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_rfid_card_batches_registration_window" ` +
        `ON "rfid_card_batches" ("registration_start_at", "registration_end_at")`,
    );

    if (!(await queryRunner.hasTable('rfid_card_requests'))) {
      await queryRunner.createTable(
        new Table({
          name: 'rfid_card_requests',
          columns: [
            {
              name: 'id',
              type: 'uuid',
              isPrimary: true,
              isGenerated: true,
              generationStrategy: 'uuid',
            },
            { name: 'batch_id', type: 'uuid' },
            { name: 'user_id', type: 'int' },
            { name: 'type', type: 'varchar', length: '20' },
            {
              name: 'status',
              type: 'varchar',
              length: '20',
              default: `'PENDING'`,
            },
            { name: 'note', type: 'text', isNullable: true },
            { name: 'replaced_card_uid', type: 'varchar', isNullable: true },
            { name: 'card_uid', type: 'varchar', isNullable: true },
            { name: 'reject_reason', type: 'text', isNullable: true },
            { name: 'processed_by', type: 'int', isNullable: true },
            { name: 'approved_at', type: 'timestamptz', isNullable: true },
            { name: 'issued_at', type: 'timestamptz', isNullable: true },
            { name: 'rejected_at', type: 'timestamptz', isNullable: true },
            { name: 'cancelled_at', type: 'timestamptz', isNullable: true },
            { name: 'created_at', type: 'timestamptz', default: 'now()' },
            { name: 'updated_at', type: 'timestamptz', default: 'now()' },
          ],
          foreignKeys: [
            new TableForeignKey({
              columnNames: ['batch_id'],
              referencedTableName: 'rfid_card_batches',
              referencedColumnNames: ['id'],
              onDelete: 'RESTRICT',
            }),
            new TableForeignKey({
              columnNames: ['user_id'],
              referencedTableName: 'users',
              referencedColumnNames: ['id'],
              onDelete: 'CASCADE',
            }),
            new TableForeignKey({
              columnNames: ['processed_by'],
              referencedTableName: 'users',
              referencedColumnNames: ['id'],
              onDelete: 'SET NULL',
            }),
          ],
        }),
        true,
      );
    }
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_rfid_card_requests_batch_status" ` +
        `ON "rfid_card_requests" ("batch_id", "status")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_rfid_card_requests_user_open" ` +
        `ON "rfid_card_requests" ("user_id") WHERE "status" IN ('PENDING', 'APPROVED')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('rfid_card_requests', true);
    await queryRunner.dropTable('rfid_card_batches', true);
    for (const name of ['issued_at', 'lost_at', 'locked_at']) {
      if (await queryRunner.hasColumn('rfid_cards', name)) {
        await queryRunner.dropColumn('rfid_cards', name);
      }
    }
  }
}
