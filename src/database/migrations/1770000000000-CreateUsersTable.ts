import { MigrationInterface, QueryRunner, Table } from 'typeorm';

export class CreateUsersTable1770000000000 implements MigrationInterface {
  name = 'CreateUsersTable1770000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'users',
        columns: [
          {
            name: 'id',
            type: 'int',
            isPrimary: true,
            isGenerated: true,
            generationStrategy: 'increment',
          },
          { name: 'userIdNumber', type: 'varchar', isNullable: true },
          { name: 'email', type: 'varchar', isUnique: true },
          { name: 'pwdHash', type: 'varchar' },
          { name: 'fullName', type: 'varchar', isNullable: true },
          { name: 'phoneNumber', type: 'varchar', isNullable: true },
          { name: 'role', type: 'varchar', default: `'student'` },
          { name: 'status', type: 'varchar', default: `'active'` },
          { name: 'reputationPoint', type: 'int', default: 0 },
          { name: 'isDelete', type: 'boolean', default: false },
          { name: 'tokenVersion', type: 'int', default: 0 },
          { name: 'createdAt', type: 'timestamptz', default: 'now()' },
          { name: 'updatedAt', type: 'timestamptz', default: 'now()' },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('users');
  }
}
