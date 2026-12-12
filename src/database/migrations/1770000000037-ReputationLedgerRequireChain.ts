import { MigrationInterface, QueryRunner } from 'typeorm';

export class ReputationLedgerRequireChain1770000000037 implements MigrationInterface {
  name = 'ReputationLedgerRequireChain1770000000037';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION reputation_events_require_chain() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'reputation_events: sự kiện mới phải thuộc chuỗi băm (chain_seq, prev_hash, row_hash)'
          USING ERRCODE = 'check_violation';
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS trg_reputation_events_require_chain ON "reputation_events"`,
    );
    await queryRunner.query(`
      CREATE TRIGGER trg_reputation_events_require_chain
        BEFORE INSERT ON "reputation_events"
        FOR EACH ROW
        WHEN (NEW.chain_seq IS NULL OR NEW.prev_hash IS NULL OR NEW.row_hash IS NULL)
        EXECUTE FUNCTION reputation_events_require_chain()
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS trg_reputation_events_require_chain ON "reputation_events"`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS reputation_events_require_chain()`,
    );
  }
}
