import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * Hủy gói tháng + hoàn tiền về ví:
 *  - price_paid / purchase_transaction_id: số tiền THỰC TRẢ lúc mua và giao dịch tương ứng -
 *    hoàn tiền phải tính trên số này, không theo giá hiện tại (Admin có thể đã đổi giá gói).
 *  - cancelled_at / refund_amount / refund_transaction_id: gói đã hủy, số tiền đã hoàn và giao
 *    dịch REFUND đã cộng vào ví. Gói đã hủy không còn được tính là "còn hiệu lực".
 *
 * Bản ghi cũ: ghép với giao dịch PACKAGE_PURCHASE của cùng user tạo trong vòng 10 giây quanh
 * lúc mua (hai bản ghi được ghi trong cùng một DB transaction); không ghép được thì lấy giá gói.
 * Dùng hasColumn vì dev DB bật synchronize có thể đã sinh sẵn cột.
 */
export class AddCancellationToUserPackages1770000000025 implements MigrationInterface {
  name = 'AddCancellationToUserPackages1770000000025';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('user_packages'))) {
      return;
    }

    const money = (name: string) =>
      new TableColumn({
        name,
        type: 'decimal',
        precision: 15,
        scale: 2,
        isNullable: true,
      });

    if (!(await queryRunner.hasColumn('user_packages', 'price_paid'))) {
      await queryRunner.addColumn('user_packages', money('price_paid'));
    }
    if (
      !(await queryRunner.hasColumn('user_packages', 'purchase_transaction_id'))
    ) {
      await queryRunner.addColumn(
        'user_packages',
        new TableColumn({
          name: 'purchase_transaction_id',
          type: 'int',
          isNullable: true,
        }),
      );
    }
    if (!(await queryRunner.hasColumn('user_packages', 'cancelled_at'))) {
      await queryRunner.addColumn(
        'user_packages',
        new TableColumn({
          name: 'cancelled_at',
          type: 'timestamptz',
          isNullable: true,
        }),
      );
    }
    if (!(await queryRunner.hasColumn('user_packages', 'refund_amount'))) {
      await queryRunner.addColumn('user_packages', money('refund_amount'));
    }
    if (
      !(await queryRunner.hasColumn('user_packages', 'refund_transaction_id'))
    ) {
      await queryRunner.addColumn(
        'user_packages',
        new TableColumn({
          name: 'refund_transaction_id',
          type: 'int',
          isNullable: true,
        }),
      );
    }

    // Ghép giao dịch mua gói gần lúc mua nhất (trong 10 giây) cho bản ghi chưa có giá thực trả.
    // Subquery tương quan: PostgreSQL không cho LATERAL trong FROM tham chiếu bảng đang UPDATE.
    await queryRunner.query(`
      UPDATE "user_packages" up
      SET "purchase_transaction_id" = (
        SELECT t."id"
        FROM "transactions" t
        WHERE t."user_id" = up."user_id"
          AND t."type" = 'PACKAGE_PURCHASE'
          AND t."status" = 'SUCCESS'
          AND ABS(EXTRACT(EPOCH FROM (t."created_at" - up."purchased_at"))) <= 10
        ORDER BY ABS(EXTRACT(EPOCH FROM (t."created_at" - up."purchased_at")))
        LIMIT 1
      )
      WHERE up."price_paid" IS NULL AND up."purchase_transaction_id" IS NULL
    `);
    await queryRunner.query(`
      UPDATE "user_packages" up
      SET "price_paid" = t."amount"
      FROM "transactions" t
      WHERE up."price_paid" IS NULL AND t."id" = up."purchase_transaction_id"
    `);
    await queryRunner.query(`
      UPDATE "user_packages" up
      SET "price_paid" = sp."price"
      FROM "service_packages" sp
      WHERE up."price_paid" IS NULL AND sp."id" = up."package_id"
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('user_packages'))) {
      return;
    }
    for (const column of [
      'refund_transaction_id',
      'refund_amount',
      'cancelled_at',
      'purchase_transaction_id',
      'price_paid',
    ]) {
      if (await queryRunner.hasColumn('user_packages', column)) {
        await queryRunner.dropColumn('user_packages', column);
      }
    }
  }
}
