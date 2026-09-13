import { MigrationInterface, QueryRunner, Table } from 'typeorm';

export class CreateRfidCardsTable1770000000009 implements MigrationInterface {
  name = 'CreateRfidCardsTable1770000000009';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'rfid_cards',
        columns: [
          {
            name: 'id',
            type: 'uuid',
            isPrimary: true,
            isGenerated: true,
            generationStrategy: 'uuid',
          },
          { name: 'card_uid', type: 'varchar', isUnique: true },
          { name: 'user_id', type: 'int' },
          { name: 'is_active', type: 'boolean', default: true },
          { name: 'created_at', type: 'timestamptz', default: 'now()' },
          { name: 'updated_at', type: 'timestamptz', default: 'now()' },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('rfid_cards');
  }
}
