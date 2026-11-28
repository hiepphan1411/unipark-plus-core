import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';
import {
  insertRuntimeParameters,
  RuntimeParameterSeed,
} from '../seeds/insert-runtime-parameters';

const PENALTY_TAGS: Record<string, string> = {
  VIOLATION_MINOR: 'REPUTATION_PENALTY_MINOR',
  VIOLATION_MODERATE: 'REPUTATION_PENALTY_MODERATE',
  VIOLATION_SEVERE: 'REPUTATION_PENALTY_SEVERE',
  FRAUD_SUSPECTED: 'REPUTATION_PENALTY_FRAUD',
};

const DEFAULT_PENALTIES: Record<string, number> = {
  VIOLATION_MINOR: -3,
  VIOLATION_MODERATE: -7,
  VIOLATION_SEVERE: -15,
  FRAUD_SUSPECTED: -20,
};

const PENALTY_LABELS: Record<string, string> = {
  VIOLATION_MINOR: 'vi phạm mức 1 (nhẹ)',
  VIOLATION_MODERATE: 'vi phạm mức 2 (trung bình)',
  VIOLATION_SEVERE: 'vi phạm mức 3 (nghiêm trọng)',
  FRAUD_SUSPECTED: 'nghi vấn gian lận',
};

const seed = (
  tag: string,
  value: number,
  description: string,
): RuntimeParameterSeed => ({
  tag,
  value: String(value),
  module: 'reputation',
  description,
});

const BENEFIT_SEEDS: readonly RuntimeParameterSeed[] = [
  seed('REPUTATION_OVERNIGHT_POINTS', -3, 'Điểm trừ khi gửi xe qua đêm, số nguyên từ -1000 đến 0.'),
  seed('REPUTATION_CLEAN_DAILY_CAP', 3, 'Số lượt được cộng điểm tối đa mỗi ngày. 0 là không cộng.'),
  seed('REPUTATION_MAX_POINTS', 100, 'Điểm uy tín tối đa, cộng điểm không vượt quá mốc này.'),
  seed('REPUTATION_RESTRICTED_THRESHOLD', 30, 'Dưới mốc này là hạng Hạn chế, bảo vệ phải xác nhận tay khi ra vào.'),
  seed('REPUTATION_FEE_DISCOUNT_EXCELLENT', 20, 'Phần trăm giảm phí lượt của hạng Xuất sắc.'),
  seed('REPUTATION_FEE_DISCOUNT_GOOD', 10, 'Phần trăm giảm phí lượt của hạng Tốt.'),
  seed('REPUTATION_FEE_DISCOUNT_IMPROVEMENT', 0, 'Phần trăm giảm phí lượt của hạng Cần cải thiện.'),
  seed('REPUTATION_FEE_DISCOUNT_WARNING', 0, 'Phần trăm giảm phí lượt của hạng Cảnh báo.'),
  seed('REPUTATION_PACKAGE_DISCOUNT_EXCELLENT', 10, 'Phần trăm giảm giá mua gói của hạng Xuất sắc.'),
  seed('REPUTATION_PACKAGE_DISCOUNT_GOOD', 5, 'Phần trăm giảm giá mua gói của hạng Tốt.'),
  seed('REPUTATION_PACKAGE_DISCOUNT_IMPROVEMENT', 0, 'Phần trăm giảm giá mua gói của hạng Cần cải thiện.'),
  seed('REPUTATION_PACKAGE_DISCOUNT_WARNING', 0, 'Phần trăm giảm giá mua gói của hạng Cảnh báo.'),
  seed('REPUTATION_DEBT_LIMIT_EXCELLENT', 50000, 'Hạn mức ghi nợ khi ví không đủ của hạng Xuất sắc (đồng).'),
  seed('REPUTATION_DEBT_LIMIT_GOOD', 30000, 'Hạn mức ghi nợ khi ví không đủ của hạng Tốt (đồng).'),
  seed('REPUTATION_DEBT_LIMIT_IMPROVEMENT', 20000, 'Hạn mức ghi nợ khi ví không đủ của hạng Cần cải thiện (đồng).'),
  seed('REPUTATION_DEBT_LIMIT_WARNING', 0, 'Hạn mức ghi nợ khi ví không đủ của hạng Cảnh báo (đồng).'),
];

export class ReputationTiersAndBenefits1770000000035 implements MigrationInterface {
  name = 'ReputationTiersAndBenefits1770000000035';

  async up(runner: QueryRunner): Promise<void> {
    await runner.query(
      `ALTER TYPE "reputation_event_type" ADD VALUE IF NOT EXISTS 'OVERNIGHT_STAY'`,
    );

    if (!(await runner.hasColumn('parking_sessions', 'reputation_discount'))) {
      await runner.addColumn(
        'parking_sessions',
        new TableColumn({
          name: 'reputation_discount',
          type: 'int',
          isNullable: true,
        }),
      );
    }

    const penalties = { ...DEFAULT_PENALTIES };
    const rows: { value: string }[] = await runner.query(
      `SELECT value FROM system_parameters WHERE tag = 'REPUTATION_PENALTY_RULES' AND is_deleted = false LIMIT 1`,
    );
    if (rows[0]) {
      try {
        const rules = JSON.parse(rows[0].value) as {
          eventType: string;
          points: number;
        }[];
        for (const rule of rules) {
          if (rule.eventType in penalties && Number.isSafeInteger(rule.points)) {
            penalties[rule.eventType] = rule.points;
          }
        }
      } catch {
        // Giá trị cũ hỏng thì giữ mặc định
      }
    }
    await insertRuntimeParameters(
      runner,
      Object.entries(PENALTY_TAGS).map(([eventType, tag]) =>
        seed(
          tag,
          penalties[eventType],
          `Điểm trừ khi ${PENALTY_LABELS[eventType]}, số nguyên từ -1000 đến 0.`,
        ),
      ),
    );
    await runner.query(
      `UPDATE system_parameters SET is_deleted = true WHERE tag = 'REPUTATION_PENALTY_RULES'`,
    );

    await insertRuntimeParameters(runner, BENEFIT_SEEDS);
  }

  async down(): Promise<void> {
    /* Giữ cấu hình quản trị viên đã sửa khi lùi code. */
  }
}
