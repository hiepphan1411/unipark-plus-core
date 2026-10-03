import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * parking_sessions.exit_confirmed_at: lúc firmware báo barrier cổng ra đã đóng sau khi xe qua hết
 * (topic unipark/gate/exit/barrier/status) - đối xứng với entry_confirmed_at của cổng vào.
 * Dùng hasColumn vì dev DB bật synchronize có thể đã sinh sẵn cột.
 */
export class AddExitConfirmedAt1770000000021 implements MigrationInterface {
  name = 'AddExitConfirmedAt1770000000021';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (
      (await queryRunner.hasTable('parking_sessions')) &&
      !(await queryRunner.hasColumn('parking_sessions', 'exit_confirmed_at'))
    ) {
      await queryRunner.addColumn(
        'parking_sessions',
        new TableColumn({
          name: 'exit_confirmed_at',
          type: 'timestamptz',
          isNullable: true,
        }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('parking_sessions', 'exit_confirmed_at')) {
      await queryRunner.dropColumn('parking_sessions', 'exit_confirmed_at');
    }
  }
}
