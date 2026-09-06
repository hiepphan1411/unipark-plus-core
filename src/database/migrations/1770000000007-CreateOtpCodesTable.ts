import { MigrationInterface, QueryRunner, Table } from 'typeorm';

export class CreateOtpCodesTable1770000000007 implements MigrationInterface {
  name = 'CreateOtpCodesTable1770000000007';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'otp_codes',
        columns: [
          {
            name: 'id',
            type: 'int',
            isPrimary: true,
            isGenerated: true,
            generationStrategy: 'increment',
          },
          { name: 'userId', type: 'int' },
          { name: 'codeHash', type: 'varchar' },
          { name: 'purpose', type: 'varchar' },
          { name: 'expiresAt', type: 'timestamptz' },
          { name: 'attemptCount', type: 'int', default: 0 },
          { name: 'used', type: 'boolean', default: false },
          { name: 'createdAt', type: 'timestamptz', default: 'now()' },
        ],
      }),
      true,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('otp_codes');
  }
}
