import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPricingRuleVehicleTypeUniqueIndex1770000000041 implements MigrationInterface {
  name = 'AddPricingRuleVehicleTypeUniqueIndex1770000000041';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const duplicates = (await queryRunner.query(
      `SELECT "vehicleType" AS type, array_agg("id" ORDER BY "id") AS ids
       FROM "pricing_rules" GROUP BY "vehicleType" HAVING COUNT(*) > 1`,
    )) as { type: string; ids: number[] }[];
    if (duplicates.length > 0) {
      const detail = duplicates
        .map((d) => `${d.type} (dòng ${d.ids.join(', ')})`)
        .join('; ');
      throw new Error(
        `Còn loại xe có nhiều dòng giá, giữ lại một dòng trước khi chạy lại migration: ${detail}`,
      );
    }
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pricing_rules_vehicle_type"
       ON "pricing_rules" ("vehicleType")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_pricing_rules_vehicle_type"`,
    );
  }
}
