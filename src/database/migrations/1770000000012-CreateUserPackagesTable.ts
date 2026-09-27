import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

/**
 * user_packages: mỗi lần mua gói (PaymentService.purchasePackage) tạo thêm 1 bản ghi mới -
 * KHÔNG gộp/nối dài, cho phép 1 user sở hữu nhiều gói cộng dồn. "Còn hiệu lực" = có ít nhất 1
 * bản ghi expires_at > NOW() (PaymentService.hasActivePackage, gọi từ VehicleCheckinService
 * lúc checkout).
 */
export class CreateUserPackagesTable1770000000012
  implements MigrationInterface
{
  name = 'CreateUserPackagesTable1770000000012';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('user_packages'))) {
      await queryRunner.createTable(
        new Table({
          name: 'user_packages',
          columns: [
            {
              name: 'id',
              type: 'int',
              isPrimary: true,
              isGenerated: true,
              generationStrategy: 'increment',
            },
            { name: 'user_id', type: 'int' },
            { name: 'package_id', type: 'int' },
            { name: 'purchased_at', type: 'timestamptz', default: 'now()' },
            { name: 'expires_at', type: 'timestamptz' },
          ],
          foreignKeys: [
            {
              columnNames: ['user_id'],
              referencedTableName: 'users',
              referencedColumnNames: ['id'],
              onDelete: 'CASCADE',
            },
            {
              columnNames: ['package_id'],
              referencedTableName: 'service_packages',
              referencedColumnNames: ['id'],
              onDelete: 'CASCADE',
            },
          ],
        }),
        true,
      );
    }

    await this.ensureIndex(queryRunner, 'user_packages', {
      name: 'IDX_user_packages_user_id_expires_at',
      columnNames: ['user_id', 'expires_at'],
    });
  }

  // TypeORM 1.x không có queryRunner.hasIndex - đọc metadata bảng rồi so theo tên index
  // (dev đang bật synchronize nên index có thể đã được sinh sẵn).
  private async ensureIndex(
    queryRunner: QueryRunner,
    tableName: string,
    options: { name: string; columnNames: string[] },
  ): Promise<void> {
    const table = await queryRunner.getTable(tableName);
    const exists =
      table?.indices.some((index) => index.name === options.name) ?? false;
    if (!exists) {
      await queryRunner.createIndex(tableName, new TableIndex(options));
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('user_packages')) {
      await queryRunner.dropTable('user_packages');
    }
  }
}
