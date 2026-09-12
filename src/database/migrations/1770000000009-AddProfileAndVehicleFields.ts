import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * Bổ sung các cột phục vụ luồng đăng ký nhiều bước trên mobile:
 * - users.gender, users.date_of_birth: thông tin cá nhân nhập ở bước 1.
 * - vehicles.brand_name, vehicles.is_default: khai báo xe ở bước 3.
 *
 * Dùng hasColumn để chạy được cả trên DB đã được TypeORM synchronize sinh sẵn cột.
 */
export class AddProfileAndVehicleFields1770000000009
  implements MigrationInterface
{
  name = 'AddProfileAndVehicleFields1770000000009';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('users', 'gender'))) {
      await queryRunner.addColumn(
        'users',
        new TableColumn({ name: 'gender', type: 'varchar', isNullable: true }),
      );
    }

    if (!(await queryRunner.hasColumn('users', 'date_of_birth'))) {
      await queryRunner.addColumn(
        'users',
        new TableColumn({
          name: 'date_of_birth',
          type: 'date',
          isNullable: true,
        }),
      );
    }

    if (!(await queryRunner.hasColumn('vehicles', 'brand_name'))) {
      await queryRunner.addColumn(
        'vehicles',
        new TableColumn({
          name: 'brand_name',
          type: 'varchar',
          isNullable: true,
        }),
      );
    }

    if (!(await queryRunner.hasColumn('vehicles', 'is_default'))) {
      await queryRunner.addColumn(
        'vehicles',
        new TableColumn({
          name: 'is_default',
          type: 'boolean',
          default: false,
        }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('vehicles', 'is_default')) {
      await queryRunner.dropColumn('vehicles', 'is_default');
    }
    if (await queryRunner.hasColumn('vehicles', 'brand_name')) {
      await queryRunner.dropColumn('vehicles', 'brand_name');
    }
    if (await queryRunner.hasColumn('users', 'date_of_birth')) {
      await queryRunner.dropColumn('users', 'date_of_birth');
    }
    if (await queryRunner.hasColumn('users', 'gender')) {
      await queryRunner.dropColumn('users', 'gender');
    }
  }
}
