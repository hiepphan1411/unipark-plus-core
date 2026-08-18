import { MigrationInterface, QueryRunner, Table } from 'typeorm';

export class CreateParkingSessionsTable1770000000002
  implements MigrationInterface
{
  name = 'CreateParkingSessionsTable1770000000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'parking_sessions',
        columns: [
          {
            name: 'id',
            type: 'int',
            isPrimary: true,
            isGenerated: true,
            generationStrategy: 'increment',
          },
          { name: 'userId', type: 'int', isNullable: true },
          { name: 'vehicleId', type: 'int' },
          { name: 'entryTime', type: 'timestamptz', default: 'now()' },
          { name: 'exitTime', type: 'timestamp', isNullable: true },
          { name: 'entryPlate', type: 'varchar' },
          { name: 'exitPlate', type: 'varchar', isNullable: true },
          { name: 'entryImage', type: 'text', isNullable: true },
          { name: 'exitImage', type: 'text', isNullable: true },
          { name: 'status', type: 'varchar', default: `'checked_in'` },
          { name: 'feeToBePaid', type: 'numeric', isNullable: true },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('parking_sessions');
  }
}
