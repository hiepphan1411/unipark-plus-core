import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Nhật ký can thiệp cổng (bảo vệ nhập tay, nút khẩn cấp, barrier mở không qua máy chủ).
 * Dev bật synchronize nên bảng có thể đã được tạo từ entity - mọi lệnh đều IF NOT EXISTS.
 */
export class CreateGateAuditLogs1770000000038 implements MigrationInterface {
  name = 'CreateGateAuditLogs1770000000038';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "gate_audit_logs" (
        "id" bigserial PRIMARY KEY,
        "chain_seq" bigint NOT NULL,
        "prev_hash" char(64) NOT NULL,
        "row_hash" char(64) NOT NULL,
        "action" varchar(40) NOT NULL,
        "direction" varchar(10) NOT NULL,
        "session_id" uuid NULL,
        "plate" varchar(20) NULL,
        "card_uid" varchar(64) NULL,
        "owner_user_id" int NULL,
        "operator_user_id" int NULL,
        "operator_name" varchar(120) NULL,
        "operator_role" varchar(20) NULL,
        "reason" varchar(40) NULL,
        "identity_proof" varchar(40) NULL,
        "note" text NULL,
        "ip_address" varchar(64) NULL,
        "occurred_at" timestamptz NOT NULL
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_gate_audit_logs_chain_seq"
        ON "gate_audit_logs" ("chain_seq")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_gate_audit_logs_session"
        ON "gate_audit_logs" ("session_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_gate_audit_logs_occurred"
        ON "gate_audit_logs" ("occurred_at")
    `);

    // Kể cả SQL thô hay tài khoản quản trị DB cũng không sửa/xoá được nhật ký
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION gate_audit_logs_append_only() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'gate_audit_logs là append-only: không được %', TG_OP;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_gate_audit_logs_append_only" ON "gate_audit_logs"`,
    );
    await queryRunner.query(`
      CREATE TRIGGER "trg_gate_audit_logs_append_only"
        BEFORE UPDATE OR DELETE ON "gate_audit_logs"
        FOR EACH ROW EXECUTE FUNCTION gate_audit_logs_append_only()
    `);
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_gate_audit_logs_no_truncate" ON "gate_audit_logs"`,
    );
    await queryRunner.query(`
      CREATE TRIGGER "trg_gate_audit_logs_no_truncate"
        BEFORE TRUNCATE ON "gate_audit_logs"
        FOR EACH STATEMENT EXECUTE FUNCTION gate_audit_logs_append_only()
    `);
  }

  // Chỉ gỡ trigger - không drop bảng để khỏi mất dữ liệu kiểm toán
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_gate_audit_logs_no_truncate" ON "gate_audit_logs"`,
    );
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_gate_audit_logs_append_only" ON "gate_audit_logs"`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS gate_audit_logs_append_only()`,
    );
  }
}
