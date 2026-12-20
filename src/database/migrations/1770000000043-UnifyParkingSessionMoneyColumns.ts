import { MigrationInterface, QueryRunner } from 'typeorm';

const MONEY_COLUMNS = ['overnight_penalty', 'reputation_discount'];

export class UnifyParkingSessionMoneyColumns1770000000043 implements MigrationInterface {
  name = 'UnifyParkingSessionMoneyColumns1770000000043';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const columns = (await queryRunner.query(
      `SELECT column_name AS name FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'parking_sessions'
         AND column_name = ANY($1) AND data_type <> 'numeric'`,
      [MONEY_COLUMNS],
    )) as { name: string }[];
    for (const { name } of columns) {
      await queryRunner.query(
        `ALTER TABLE "parking_sessions" ALTER COLUMN "${name}" TYPE numeric(12,2)`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const name of MONEY_COLUMNS) {
      await queryRunner.query(
        `ALTER TABLE "parking_sessions" ALTER COLUMN "${name}" TYPE integer USING ROUND("${name}")::integer`,
      );
    }
  }
}
