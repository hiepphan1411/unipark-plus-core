import { MigrationInterface, QueryRunner } from 'typeorm';

interface ExistingPricingRule {
  id: number;
  effectiveFrom: Date | null;
}

export class AddPricingRuleSchedule1770000000047 implements MigrationInterface {
  name = 'AddPricingRuleSchedule1770000000047';

  async up(runner: QueryRunner): Promise<void> {
    // Các migration trước đây chỉ thêm cột nếu bảng đã được TypeORM tạo.
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "pricing_rules" (
        "id" SERIAL PRIMARY KEY,
        "vehicleType" varchar(50) NOT NULL,
        "basePrice" numeric(10,2) NOT NULL DEFAULT 0,
        "overnightPenalty" numeric(10,2) NOT NULL DEFAULT 15000,
        "maxHours" integer NOT NULL DEFAULT 4,
        "overtimeFee" numeric(10,2) NOT NULL DEFAULT 0,
        "nightPrice" numeric(10,2) NOT NULL DEFAULT 0,
        "nightStartHour" integer NOT NULL DEFAULT 22,
        "nightEndHour" integer NOT NULL DEFAULT 6,
        "createdAt" timestamp NOT NULL DEFAULT now(),
        "updatedAt" timestamp NOT NULL DEFAULT now()
      )
    `);
    await runner.query(`
      ALTER TABLE "pricing_rules"
        ADD COLUMN IF NOT EXISTS "name" varchar(100),
        ADD COLUMN IF NOT EXISTS "effectiveFrom" timestamptz
    `);

    // Một loại xe có thể có nhiều phiên bản giá với các mốc hiệu lực khác nhau.
    await runner.query('DROP INDEX IF EXISTS "UQ_pricing_rules_vehicle_type"');
    const [{ active }]: { active: boolean }[] = await runner.query(`
      SELECT EXISTS (
        SELECT 1 FROM "pricing_rules" WHERE "effectiveFrom" <= statement_timestamp()
      ) AS active
    `);
    if (!active) {
      // Giữ đúng dòng getPrimaryRule() đã dùng trước khi chuyển sang lịch giá.
      const rules: ExistingPricingRule[] = await runner.query(
        `SELECT "id", "effectiveFrom" FROM "pricing_rules" ORDER BY "id" ASC`,
      );
      const baselineId = process.env.PRICING_BASELINE_RULE_ID;
      const baseline = baselineId
        ? rules.find(
            (rule) =>
              String(rule.id) === baselineId && rule.effectiveFrom === null,
          )
        : rules.find((rule) => rule.effectiveFrom === null);
      if (baselineId && !baseline) {
        throw new Error(
          'PRICING_BASELINE_RULE_ID không khớp biểu giá cũ trong pricing_rules.',
        );
      }

      if (baseline) {
        await runner.query(
          `UPDATE "pricing_rules" SET "effectiveFrom" = statement_timestamp() WHERE "id" = $1`,
          [baseline.id],
        );
      } else {
        await runner.query(`
          INSERT INTO "pricing_rules" ("name", "vehicleType", "basePrice", "overnightPenalty", "effectiveFrom")
          VALUES ('Biểu giá mặc định', 'motorcycle', 3000, 15000, statement_timestamp())
        `);
      }
    }

    await runner.query(`
      UPDATE "pricing_rules" SET "name" = 'Biểu giá #' || "id" WHERE "name" IS NULL
    `);
    await runner.query(
      `ALTER TABLE "pricing_rules"
         ALTER COLUMN "name" SET NOT NULL,
         ALTER COLUMN "name" SET DEFAULT 'Biểu giá ban đầu'`,
    );
    await runner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pricing_rules_effective_from"
      ON "pricing_rules" ("effectiveFrom")
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    const [{ hasSchedules }]: { hasSchedules: boolean }[] = await runner.query(`
      SELECT (count(*) > 1) AS "hasSchedules" FROM "pricing_rules" WHERE "effectiveFrom" IS NOT NULL
    `);
    if (hasSchedules) {
      throw new Error('Không thể hoàn tác schema khi đã có lịch biểu giá.');
    }

    await runner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pricing_rules_vehicle_type"
      ON "pricing_rules" ("vehicleType")
    `);
    await runner.query(
      `DROP INDEX IF EXISTS "UQ_pricing_rules_effective_from"`,
    );
    await runner.query(`
      ALTER TABLE "pricing_rules" DROP COLUMN "effectiveFrom", DROP COLUMN "name"
    `);
  }
}
