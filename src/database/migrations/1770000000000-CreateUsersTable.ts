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
            type: 'uuid',
            isPrimary: true,
            default: 'gen_random_uuid()',
          },
          { name: 'email', type: 'varchar', isUnique: true },
          { name: 'passwordHash', type: 'varchar' },
          { name: 'role', type: 'varchar', default: `'student'` },
          { name: 'hoTen', type: 'varchar', isNullable: true },
          { name: 'soDienThoai', type: 'varchar', isNullable: true },
          { name: 'tokenVersion', type: 'int', default: 0 },
          { name: 'diemUyTin', type: 'int', default: 0 },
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
