import { MigrationInterface, QueryRunner, Table } from 'typeorm';

export class CreateVehiclesTable1770000000001 implements MigrationInterface {
  name = 'CreateVehiclesTable1770000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'vehicles',
        columns: [
          {
            name: 'id',
            type: 'int',
            isPrimary: true,
            isGenerated: true,
            generationStrategy: 'increment',
          },
          { name: 'plate', type: 'varchar', isUnique: true },
          { name: 'ownerId', type: 'int', isNullable: true },
          { name: 'isDelete', type: 'boolean', default: false },
          { name: 'createdAt', type: 'timestamptz', default: 'now()' },
          { name: 'updatedAt', type: 'timestamptz', default: 'now()' },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('vehicles');
  }
}
