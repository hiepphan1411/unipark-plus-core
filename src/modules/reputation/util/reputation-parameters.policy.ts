import {
  defineRuntimePolicy,
  numberParameter,
  PolicyValues,
} from '../../system/util/runtime-parameter.policy';
import {
  DIEM_ANH_HUONG,
  ReputationEventType,
  ReputationStatusLabel,
  ReputationTier,
  SUMMARY_WINDOW_DAYS,
  TIER_LABEL,
} from './reputation.constants';

const number = (
  tag: string,
  defaultValue: number,
  min: number,
  description: string,
  max = 2147483647,
) =>
  numberParameter({
    tag,
    module: 'reputation',
    defaultValue,
    min,
    max,
    description,
  });

const penalty = (tag: string, event: ReputationEventType, label: string) =>
  number(
    tag,
    DIEM_ANH_HUONG[event],
    -1000,
    `Điểm trừ khi ${label}, số nguyên từ -1000 đến 0. Chỉ áp dụng sự kiện mới.`,
    0,
  );

const percent = (tag: string, defaultValue: number, description: string) =>
  number(tag, defaultValue, 0, description, 100);

export const REPUTATION_POLICY = defineRuntimePolicy(
  {
    minorPenalty: penalty(
      'REPUTATION_PENALTY_MINOR',
      ReputationEventType.VIOLATION_MINOR,
      'vi phạm mức 1 (nhẹ)',
    ),
    moderatePenalty: penalty(
      'REPUTATION_PENALTY_MODERATE',
      ReputationEventType.VIOLATION_MODERATE,
      'vi phạm mức 2 (trung bình)',
    ),
    severePenalty: penalty(
      'REPUTATION_PENALTY_SEVERE',
      ReputationEventType.VIOLATION_SEVERE,
      'vi phạm mức 3 (nghiêm trọng)',
    ),
    fraudPenalty: penalty(
      'REPUTATION_PENALTY_FRAUD',
      ReputationEventType.FRAUD_SUSPECTED,
      'nghi vấn gian lận',
    ),
    overnightPenalty: penalty(
      'REPUTATION_OVERNIGHT_POINTS',
      ReputationEventType.OVERNIGHT_STAY,
      'gửi xe qua đêm',
    ),
    cleanCheckinPoints: number(
      'REPUTATION_CLEAN_CHECKIN_POINTS',
      DIEM_ANH_HUONG.CHECKIN_CLEAN,
      0,
      'Điểm cộng cho mỗi lượt ra đúng quy định (không qua đêm, không ghi nợ).',
      1000,
    ),
    cleanDailyCap: number(
      'REPUTATION_CLEAN_DAILY_CAP',
      3,
      0,
      'Số lượt được cộng điểm tối đa mỗi ngày, tránh ra vào liên tục để cộng điểm. 0 là không cộng.',
      100,
    ),
    maxPoints: number(
      'REPUTATION_MAX_POINTS',
      100,
      1,
      'Điểm uy tín tối đa, cộng điểm không vượt quá mốc này.',
      100000,
    ),
    excellentThreshold: number(
      'REPUTATION_EXCELLENT_THRESHOLD',
      90,
      0,
      'Điểm tối thiểu của hạng Xuất sắc.',
    ),
    goodThreshold: number(
      'REPUTATION_GOOD_THRESHOLD',
      70,
      0,
      'Điểm tối thiểu của hạng Tốt.',
    ),
    improvementThreshold: number(
      'REPUTATION_IMPROVEMENT_THRESHOLD',
      50,
      0,
      'Điểm tối thiểu của hạng Cần cải thiện, thấp hơn là Cảnh báo.',
    ),
    restrictedThreshold: number(
      'REPUTATION_RESTRICTED_THRESHOLD',
      30,
      0,
      'Dưới mốc này là hạng Hạn chế: thẻ và điện thoại không tự mở cổng, bảo vệ phải xác nhận tay.',
    ),
    excellentFeeDiscount: percent(
      'REPUTATION_FEE_DISCOUNT_EXCELLENT',
      20,
      'Phần trăm giảm phí lượt của hạng Xuất sắc.',
    ),
    goodFeeDiscount: percent(
      'REPUTATION_FEE_DISCOUNT_GOOD',
      10,
      'Phần trăm giảm phí lượt của hạng Tốt.',
    ),
    improvementFeeDiscount: percent(
      'REPUTATION_FEE_DISCOUNT_IMPROVEMENT',
      0,
      'Phần trăm giảm phí lượt của hạng Cần cải thiện.',
    ),
    warningFeeDiscount: percent(
      'REPUTATION_FEE_DISCOUNT_WARNING',
      0,
      'Phần trăm giảm phí lượt của hạng Cảnh báo.',
    ),
    excellentPackageDiscount: percent(
      'REPUTATION_PACKAGE_DISCOUNT_EXCELLENT',
      10,
      'Phần trăm giảm giá mua gói của hạng Xuất sắc.',
    ),
    goodPackageDiscount: percent(
      'REPUTATION_PACKAGE_DISCOUNT_GOOD',
      5,
      'Phần trăm giảm giá mua gói của hạng Tốt.',
    ),
    improvementPackageDiscount: percent(
      'REPUTATION_PACKAGE_DISCOUNT_IMPROVEMENT',
      0,
      'Phần trăm giảm giá mua gói của hạng Cần cải thiện.',
    ),
    warningPackageDiscount: percent(
      'REPUTATION_PACKAGE_DISCOUNT_WARNING',
      0,
      'Phần trăm giảm giá mua gói của hạng Cảnh báo.',
    ),
    excellentDebtLimit: number(
      'REPUTATION_DEBT_LIMIT_EXCELLENT',
      50000,
      0,
      'Hạn mức ghi nợ khi ví không đủ của hạng Xuất sắc (đồng).',
    ),
    goodDebtLimit: number(
      'REPUTATION_DEBT_LIMIT_GOOD',
      30000,
      0,
      'Hạn mức ghi nợ khi ví không đủ của hạng Tốt (đồng).',
    ),
    improvementDebtLimit: number(
      'REPUTATION_DEBT_LIMIT_IMPROVEMENT',
      20000,
      0,
      'Hạn mức ghi nợ khi ví không đủ của hạng Cần cải thiện (đồng).',
    ),
    warningDebtLimit: number(
      'REPUTATION_DEBT_LIMIT_WARNING',
      0,
      0,
      'Hạn mức ghi nợ khi ví không đủ của hạng Cảnh báo (đồng).',
    ),
    summaryWindowDays: number(
      'REPUTATION_SUMMARY_WINDOW_DAYS',
      SUMMARY_WINDOW_DAYS,
      1,
      'Số ngày gần đây để thống kê vi phạm trong phần tổng quan uy tín của tài khoản.',
      100000000,
    ),
    adminViolationWindowDays: number(
      'ADMIN_VIOLATION_WINDOW_DAYS',
      30,
      1,
      'Số ngày gần đây để đếm vi phạm trên chi tiết người dùng của quản trị.',
      100000000,
    ),
  },
  (values) => {
    if (!(
      values.excellentThreshold > values.goodThreshold &&
      values.goodThreshold > values.improvementThreshold &&
      values.improvementThreshold > values.restrictedThreshold
    ))
      throw Error(
        'Ngưỡng uy tín phải theo thứ tự Xuất sắc > Tốt > Cần cải thiện > Hạn chế >= 0.',
      );
  },
);

export type ReputationPolicyValues = PolicyValues<
  typeof REPUTATION_POLICY.definitions
>;

export interface ReputationBenefits {
  tier: ReputationTier;
  label: ReputationStatusLabel;
  feeDiscountPercent: number;
  packageDiscountPercent: number;
  debtLimit: number;
  requiresGuardApproval: boolean;
}

export function reputationLevels(
  policy: ReputationPolicyValues,
): readonly { min: number; label: ReputationStatusLabel }[] {
  return [
    { min: policy.excellentThreshold, label: ReputationStatusLabel.XUAT_SAC },
    { min: policy.goodThreshold, label: ReputationStatusLabel.TOT },
    {
      min: policy.improvementThreshold,
      label: ReputationStatusLabel.CAN_CAI_THIEN,
    },
    { min: policy.restrictedThreshold, label: ReputationStatusLabel.CANH_BAO },
    { min: Number.NEGATIVE_INFINITY, label: ReputationStatusLabel.HAN_CHE },
  ];
}

export function resolveTier(
  points: number,
  policy: ReputationPolicyValues,
): ReputationTier {
  if (points >= policy.excellentThreshold) return ReputationTier.EXCELLENT;
  if (points >= policy.goodThreshold) return ReputationTier.GOOD;
  if (points >= policy.improvementThreshold) return ReputationTier.IMPROVEMENT;
  if (points >= policy.restrictedThreshold) return ReputationTier.WARNING;
  return ReputationTier.RESTRICTED;
}

export function resolveBenefits(
  points: number,
  policy: ReputationPolicyValues,
): ReputationBenefits {
  const tier = resolveTier(points, policy);
  const byTier: Record<ReputationTier, [number, number, number]> = {
    EXCELLENT: [
      policy.excellentFeeDiscount,
      policy.excellentPackageDiscount,
      policy.excellentDebtLimit,
    ],
    GOOD: [
      policy.goodFeeDiscount,
      policy.goodPackageDiscount,
      policy.goodDebtLimit,
    ],
    IMPROVEMENT: [
      policy.improvementFeeDiscount,
      policy.improvementPackageDiscount,
      policy.improvementDebtLimit,
    ],
    WARNING: [
      policy.warningFeeDiscount,
      policy.warningPackageDiscount,
      policy.warningDebtLimit,
    ],
    RESTRICTED: [0, 0, 0],
  };
  const [feeDiscountPercent, packageDiscountPercent, debtLimit] = byTier[tier];
  return {
    tier,
    label: TIER_LABEL[tier],
    feeDiscountPercent,
    packageDiscountPercent,
    debtLimit,
    requiresGuardApproval: tier === ReputationTier.RESTRICTED,
  };
}
