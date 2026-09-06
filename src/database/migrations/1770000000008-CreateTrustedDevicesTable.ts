import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

export class CreateTrustedDevicesTable1770000000008 implements MigrationInterface {
  name = 'CreateTrustedDevicesTable1770000000008';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'trusted_devices',
        columns: [
          {
            name: 'id',
            type: 'int',
            isPrimary: true,
            isGenerated: true,
            generationStrategy: 'increment',
          },
          { name: 'userId', type: 'int' },
          { name: 'deviceFingerprint', type: 'varchar' },
          { name: 'deviceName', type: 'varchar', isNullable: true },
          { name: 'lastUsedAt', type: 'timestamptz' },
          { name: 'createdAt', type: 'timestamptz', default: 'now()' },
        ],
      }),
      true,
    );

    await queryRunner.createIndex(
      'trusted_devices',
      new TableIndex({
        name: 'IDX_trusted_devices_userId_deviceFingerprint',
        columnNames: ['userId', 'deviceFingerprint'],
        isUnique: true,
      }),
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('trusted_devices');
  }
}
