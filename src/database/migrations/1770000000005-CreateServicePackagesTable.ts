import { MigrationInterface, QueryRunner, Table } from 'typeorm';

export class CreateServicePackagesTable1770000000005 implements MigrationInterface {
  name = 'CreateServicePackagesTable1770000000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'service_packages',
        columns: [
          {
            name: 'id',
            type: 'int',
            isPrimary: true,
            isGenerated: true,
            generationStrategy: 'increment',
          },
          { name: 'name', type: 'varchar' },
          { name: 'price', type: 'decimal', precision: 15, scale: 2 },
          { name: 'durationDays', type: 'int' },
          { name: 'isActive', type: 'boolean', default: true },
          { name: 'createdAt', type: 'timestamptz', default: 'now()' },
        ],
      }),
      true,
    );

    // Seed vài gói mẫu để test luồng mua gói ngay mà không cần thao tác DB thủ công.
    // Bảng thực tế (do synchronize sinh ra từ entity) dùng tên cột snake_case
    // (duration_days) chứ không phải camelCase như cột khai trong Table() ở trên - sửa lại
    // cho khớp, đồng thời chỉ seed khi bảng còn rỗng (idempotent, tránh chèn trùng nếu
    // migration này chạy lại sau khi đã có dữ liệu qua đường khác).
    const existing = await queryRunner.query(
      `SELECT COUNT(*) FROM "service_packages"`,
    );
    if (Number(existing[0].count) === 0) {
      await queryRunner.query(`
        INSERT INTO "service_packages" ("name", "price", "duration_days") VALUES
          ('Gói tháng - Xe máy', 150000, 30),
          ('Gói tháng - Ô tô', 800000, 30),
          ('Gói học kỳ - Xe máy', 750000, 150)
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('service_packages');
  }
}
