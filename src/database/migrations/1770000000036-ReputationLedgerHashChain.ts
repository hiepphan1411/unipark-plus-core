import { MigrationInterface, QueryRunner } from 'typeorm';

export class ReputationLedgerHashChain1770000000036 implements MigrationInterface {
  name = 'ReputationLedgerHashChain1770000000036';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "reputation_events"
        ADD COLUMN IF NOT EXISTS "chain_seq" bigint NULL,
        ADD COLUMN IF NOT EXISTS "prev_hash" char(64) NULL,
        ADD COLUMN IF NOT EXISTS "row_hash" char(64) NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_reputation_events_chain_seq"
        ON "reputation_events" ("chain_seq") WHERE "chain_seq" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_reputation_events_chain_seq"`,
    );
  }
}
