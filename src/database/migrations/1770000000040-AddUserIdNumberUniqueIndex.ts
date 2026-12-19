import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserIdNumberUniqueIndex1770000000040 implements MigrationInterface {
  name = 'AddUserIdNumberUniqueIndex1770000000040';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "users" SET "user_id_number" = NULLIF(BTRIM("user_id_number"), '')
       WHERE "user_id_number" IS DISTINCT FROM NULLIF(BTRIM("user_id_number"), '')`,
    );
    const duplicates = (await queryRunner.query(
      `SELECT "user_id_number" AS code, array_agg("id" ORDER BY "id") AS ids
       FROM "users" WHERE "user_id_number" IS NOT NULL
       GROUP BY "user_id_number" HAVING COUNT(*) > 1`,
    )) as { code: string; ids: number[] }[];
    if (duplicates.length > 0) {
      const detail = duplicates
        .map((d) => `${d.code} (tài khoản ${d.ids.join(', ')})`)
        .join('; ');
      throw new Error(
        `Còn mã số bị trùng, xử lý trước khi chạy lại migration: ${detail}`,
      );
    }
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_users_user_id_number"
       ON "users" ("user_id_number") WHERE user_id_number IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_users_user_id_number"`);
  }
}
