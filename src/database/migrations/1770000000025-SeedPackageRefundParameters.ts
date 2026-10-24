import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tham số chính sách hoàn tiền gói vào ví (PaymentService đọc qua SystemParametersService):
 *  - PACKAGE_REFUND_WINDOW_HOURS: số giờ kể từ lúc mua còn được yêu cầu hoàn tiền.
 *  - PACKAGE_REFUND_ALLOW_IF_USED: cho hoàn cả khi gói đã có lượt gửi xe hay không.
 * Chỉ thêm khi chưa có để không ghi đè giá trị Admin đã chỉnh trên web.
 */
const REFUND_PARAMETERS = [
  {
    tag: 'PACKAGE_REFUND_WINDOW_HOURS',
    value: '48',
    description: 'Hours after purchase during which a package can be refunded to the wallet.',
    dataType: 'number',
  },
  {
    tag: 'PACKAGE_REFUND_ALLOW_IF_USED',
    value: 'false',
    description: 'Allow refunding a package that already has parking sessions.',
    dataType: 'boolean',
  },
];

export class SeedPackageRefundParameters1770000000025 implements MigrationInterface {
  name = 'SeedPackageRefundParameters1770000000025';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('system_parameters'))) {
      return;
    }

    for (const parameter of REFUND_PARAMETERS) {
      await queryRunner.query(
        `
        INSERT INTO "system_parameters" (
          "tag", "value", "description", "is_visible", "created_at", "module",
          "data_type", "is_multi", "default_value", "sort_order", "is_config_web", "is_deleted"
        )
        SELECT
          $1::varchar, $2, $3, true, now(), 'payment',
          $4, false, $2, (SELECT COALESCE(MAX("sort_order"), 0) + 1 FROM "system_parameters"),
          true, false
        WHERE NOT EXISTS (
          SELECT 1 FROM "system_parameters"
          WHERE "tag" = $1::varchar AND "is_deleted" = false
        )
        `,
        [
          parameter.tag,
          parameter.value,
          parameter.description,
          parameter.dataType,
        ],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('system_parameters'))) {
      return;
    }
    await queryRunner.query(
      `DELETE FROM "system_parameters" WHERE "tag" = ANY($1)`,
      [REFUND_PARAMETERS.map((parameter) => parameter.tag)],
    );
  }
}
