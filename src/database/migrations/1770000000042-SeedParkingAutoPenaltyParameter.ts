import { MigrationInterface, QueryRunner } from 'typeorm';
import { insertRuntimeParameters } from '../seeds/insert-runtime-parameters';

export class SeedParkingAutoPenaltyParameter1770000000042 implements MigrationInterface {
  name = 'SeedParkingAutoPenaltyParameter1770000000042';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await insertRuntimeParameters(queryRunner, [
      {
        tag: 'PARKING_AUTO_PENALTY',
        value: 'false',
        description:
          'Tự động trừ điểm uy tín khi hết thời gian chỉnh xe. Tắt: chờ bảo vệ xác nhận rồi mới trừ.',
        module: 'reputation',
        dataType: 'boolean',
      },
    ]);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM system_parameters WHERE tag = 'PARKING_AUTO_PENALTY'`,
    );
  }
}
