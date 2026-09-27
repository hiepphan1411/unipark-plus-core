import { MigrationInterface, QueryRunner, Table } from 'typeorm';

/**
 * gates: nhóm 1 cặp camera vào/ra (camera_configs) thuộc cùng 1 cổng vật lý - dùng cho màn hình
 * gộp checkin/checkout (mỗi bên trái/phải hiển thị đúng camera của gate đang chọn). Không tận
 * dụng cột camera_configs.gate_id cũ (free-text, chưa từng được ghi/đọc ở đâu) - bảng này là cơ
 * chế nhóm formal thay thế.
 *
 * Kèm seed idempotent: 1 dòng camera_configs mới (EXIT_GATE_CAM_01, ip_camera=NULL - CHƯA có
 * thiết bị thật, tự UPDATE sau khi có) + 1 dòng gates (MAIN_GATE) nối camera vào đã có sẵn với
 * camera ra vừa tạo. Seed qua migration (chạy đúng 1 lần, có tracking trong bảng `migrations`)
 * thay vì seeder code chạy mỗi lần khởi động app - tránh ghi đè lại mỗi lần start backend.
 */
export class CreateGatesTable1770000000017 implements MigrationInterface {
  name = 'CreateGatesTable1770000000017';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('gates'))) {
      await queryRunner.createTable(
        new Table({
          name: 'gates',
          columns: [
            {
              name: 'id',
              type: 'uuid',
              isPrimary: true,
              isGenerated: true,
              generationStrategy: 'uuid',
            },
            { name: 'code', type: 'varchar', isUnique: true },
            { name: 'name', type: 'varchar' },
            {
              name: 'entry_camera_id',
              type: 'uuid',
              isNullable: true,
              isUnique: true,
            },
            {
              name: 'exit_camera_id',
              type: 'uuid',
              isNullable: true,
              isUnique: true,
            },
            { name: 'is_active', type: 'boolean', default: true },
            { name: 'created_at', type: 'timestamptz', default: 'now()' },
            { name: 'updated_at', type: 'timestamptz', default: 'now()' },
          ],
          foreignKeys: [
            {
              columnNames: ['entry_camera_id'],
              referencedTableName: 'camera_configs',
              referencedColumnNames: ['id'],
              onDelete: 'SET NULL',
            },
            {
              columnNames: ['exit_camera_id'],
              referencedTableName: 'camera_configs',
              referencedColumnNames: ['id'],
              onDelete: 'SET NULL',
            },
          ],
        }),
        true,
      );
    }

    await this.seedExitCameraAndMainGate(queryRunner);
  }

  private async seedExitCameraAndMainGate(queryRunner: QueryRunner): Promise<void> {
    const existingExitCamera = await queryRunner.query(
      `SELECT id FROM camera_configs WHERE camera_code = 'EXIT_GATE_CAM_01'`,
    );
    let exitCameraId: string;
    if (existingExitCamera.length === 0) {
      const inserted = await queryRunner.query(`
        INSERT INTO camera_configs (camera_code, type, ip_camera, created_at, updated_at)
        VALUES ('EXIT_GATE_CAM_01', 'exit_gate', NULL, now(), now())
        RETURNING id
      `);
      exitCameraId = inserted[0].id;
    } else {
      exitCameraId = existingExitCamera[0].id;
    }

    const existingGate = await queryRunner.query(
      `SELECT id FROM gates WHERE code = 'MAIN_GATE'`,
    );
    if (existingGate.length === 0) {
      const entryCamera = await queryRunner.query(
        `SELECT id FROM camera_configs WHERE camera_code = 'ENTRY_GATE_CAM_01'`,
      );
      const entryCameraId: string | null = entryCamera[0]?.id ?? null;
      await queryRunner.query(
        `
        INSERT INTO gates (code, name, entry_camera_id, exit_camera_id, is_active, created_at, updated_at)
        VALUES ('MAIN_GATE', 'Cổng chính', $1, $2, true, now(), now())
        `,
        [entryCameraId, exitCameraId],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('gates')) {
      await queryRunner.dropTable('gates');
    }
    await queryRunner.query(
      `DELETE FROM camera_configs WHERE camera_code = 'EXIT_GATE_CAM_01'`,
    );
  }
}
