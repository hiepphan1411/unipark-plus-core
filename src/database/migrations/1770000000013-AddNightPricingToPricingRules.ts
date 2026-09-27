import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * Thêm khung giá ban đêm cho pricing_rules: mỗi dòng giá tự cấu hình nightPrice + khung giờ áp
 * dụng (nightStartHour/nightEndHour, hỗ trợ vắt qua nửa đêm khi start > end, vd 22 -> 6).
 * overtimeFee giữ nguyên - không phân biệt ngày/đêm, chỉ giá cơ bản mới phân biệt.
 *
 * Bảng pricing_rules chưa có migration tạo bảng riêng (do TypeORM synchronize sinh ra ở DB
 * dev) - hasTable guard ở đây để không lỗi trên DB chưa từng khởi tạo bảng. Cột đặt tên
 * camelCase giống hệt property entity vì dự án không dùng naming strategy snake_case cho
 * pricing_rules/service_packages (basePrice/maxHours/durationDays đều camelCase).
 */
export class AddNightPricingToPricingRules1770000000013
  implements MigrationInterface
{
  name = 'AddNightPricingToPricingRules1770000000013';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('pricing_rules'))) {
      return;
    }

    if (!(await queryRunner.hasColumn('pricing_rules', 'nightPrice'))) {
      await queryRunner.addColumn(
        'pricing_rules',
        new TableColumn({
          name: 'nightPrice',
          type: 'decimal',
          precision: 10,
          scale: 2,
          default: 0,
        }),
      );
    }

    if (!(await queryRunner.hasColumn('pricing_rules', 'nightStartHour'))) {
      await queryRunner.addColumn(
        'pricing_rules',
        new TableColumn({ name: 'nightStartHour', type: 'int', default: 22 }),
      );
    }

    if (!(await queryRunner.hasColumn('pricing_rules', 'nightEndHour'))) {
      await queryRunner.addColumn(
        'pricing_rules',
        new TableColumn({ name: 'nightEndHour', type: 'int', default: 6 }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('pricing_rules'))) return;
    if (await queryRunner.hasColumn('pricing_rules', 'nightEndHour')) {
      await queryRunner.dropColumn('pricing_rules', 'nightEndHour');
    }
    if (await queryRunner.hasColumn('pricing_rules', 'nightStartHour')) {
      await queryRunner.dropColumn('pricing_rules', 'nightStartHour');
    }
    if (await queryRunner.hasColumn('pricing_rules', 'nightPrice')) {
      await queryRunner.dropColumn('pricing_rules', 'nightPrice');
    }
  }
}
