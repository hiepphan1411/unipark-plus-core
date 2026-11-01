import {
  MigrationInterface,
  QueryRunner,
  Table,
  TableForeignKey,
} from 'typeorm';

/**
 * Đơn xin nghỉ của bảo vệ: bảo vệ gửi, Admin duyệt; đơn đã duyệt được bộ xếp ca tự động và form
 * xếp tay tôn trọng. Kiểm tra hasTable vì dev bật synchronize có thể đã sinh sẵn bảng.
 */
export class CreateGuardLeaveRequests1770000000029 implements MigrationInterface {
  name = 'CreateGuardLeaveRequests1770000000029';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('guard_leave_requests'))) {
      await queryRunner.createTable(
        new Table({
          name: 'guard_leave_requests',
          columns: [
            {
              name: 'id',
              type: 'uuid',
              isPrimary: true,
              isGenerated: true,
              generationStrategy: 'uuid',
            },
            { name: 'guard_id', type: 'int' },
            { name: 'from_date', type: 'date' },
            { name: 'to_date', type: 'date' },
            { name: 'reason', type: 'text' },
            { name: 'status', type: 'varchar', default: "'PENDING'" },
            { name: 'reviewed_by', type: 'int', isNullable: true },
            { name: 'reviewed_at', type: 'timestamptz', isNullable: true },
            { name: 'review_note', type: 'text', isNullable: true },
            { name: 'created_at', type: 'timestamptz', default: 'now()' },
            { name: 'updated_at', type: 'timestamptz', default: 'now()' },
          ],
          foreignKeys: [
            new TableForeignKey({
              columnNames: ['guard_id'],
              referencedTableName: 'users',
              referencedColumnNames: ['id'],
              onDelete: 'CASCADE',
            }),
            new TableForeignKey({
              columnNames: ['reviewed_by'],
              referencedTableName: 'users',
              referencedColumnNames: ['id'],
              onDelete: 'SET NULL',
            }),
          ],
        }),
      );
    }
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_guard_leave_status_from" ON "guard_leave_requests" ("status", "from_date")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_guard_leave_guard_from" ON "guard_leave_requests" ("guard_id", "from_date")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "guard_leave_requests"`);
  }
}
