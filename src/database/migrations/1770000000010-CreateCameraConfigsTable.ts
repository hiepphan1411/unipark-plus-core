import { MigrationInterface, QueryRunner, Table } from 'typeorm';

export class CreateCameraConfigsTable1770000000010 implements MigrationInterface {
  name = 'CreateCameraConfigsTable1770000000010';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'camera_configs',
        columns: [
          {
            name: 'id',
            type: 'uuid',
            isPrimary: true,
            isGenerated: true,
            generationStrategy: 'uuid',
          },
          { name: 'camera_code', type: 'varchar', isUnique: true },
          { name: 'type', type: 'varchar', default: `'entry_gate'` },
          { name: 'gate_id', type: 'varchar', isNullable: true },
          { name: 'roi_region', type: 'text', isNullable: true },
          { name: 'angle_threshold', type: 'float', isNullable: true },
          { name: 'ip_camera', type: 'varchar', isNullable: true },
          { name: 'created_at', type: 'timestamptz', default: 'now()' },
          { name: 'updated_at', type: 'timestamptz', default: 'now()' },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('camera_configs');
  }
}
