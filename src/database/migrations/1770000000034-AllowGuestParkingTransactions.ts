import { MigrationInterface, QueryRunner } from 'typeorm';

// Schema only. No backfill of historical guest payments or configuration changes.
export class AllowGuestParkingTransactions1770000000034 implements MigrationInterface {
  name = 'AllowGuestParkingTransactions1770000000034';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "transactions" ALTER COLUMN "wallet_id" DROP NOT NULL',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // PostgreSQL refuses rollback if guest transactions exist; never delete financial history.
    await queryRunner.query(
      'ALTER TABLE "transactions" ALTER COLUMN "wallet_id" SET NOT NULL',
    );
  }
}
