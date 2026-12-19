export type BusinessConfigSection = 'parking' | 'points' | 'tiers' | 'wallet';
export type BusinessConfigSource = 'setting' | 'parameter' | 'pricing';
export type BusinessConfigKind = 'number' | 'boolean';

export interface BusinessConfigDefinition {
  key: string;
  section: BusinessConfigSection;
  source: BusinessConfigSource;
  label: string;
  hint?: string;
  unit: string;
  kind: BusinessConfigKind;
  /** Chỉ dùng cho tham số chưa khai trong runtime policy và cho bảng giá. */
  defaultValue?: number;
  min?: number;
  max?: number;
}

const parameter = (
  key: string,
  section: BusinessConfigSection,
  label: string,
  unit: string,
  hint?: string,
): BusinessConfigDefinition => ({
  key,
  section,
  source: 'parameter',
  label,
  unit,
  hint,
  kind: 'number',
});

const tier = (prefix: string, unit: string, label: string) =>
  (['EXCELLENT', 'GOOD', 'IMPROVEMENT', 'WARNING'] as const).map((name) =>
    parameter(`${prefix}_${name}`, 'tiers', label, unit),
  );

export const BUSINESS_CONFIG: readonly BusinessConfigDefinition[] = [
  {
    key: 'parking.totalSlots',
    section: 'parking',
    source: 'setting',
    label: 'Tổng số chỗ đỗ',
    unit: 'chỗ',
    kind: 'number',
  },
  {
    key: 'pricing.basePrice',
    section: 'parking',
    source: 'pricing',
    label: 'Phí mỗi lượt gửi',
    hint: 'Khách có gói tháng được miễn khoản này.',
    unit: 'đ',
    kind: 'number',
    defaultValue: 3000,
    min: 0,
    max: 1_000_000,
  },
  {
    key: 'pricing.overnightPenalty',
    section: 'parking',
    source: 'pricing',
    label: 'Phí phạt gửi qua đêm',
    hint: 'Thu thêm khi xe còn trong bãi lúc 0 giờ, kể cả khách có gói.',
    unit: 'đ',
    kind: 'number',
    defaultValue: 15000,
    min: 0,
    max: 1_000_000,
  },

  {
    key: 'reputation.initialPoints',
    section: 'points',
    source: 'setting',
    label: 'Điểm khi tạo tài khoản',
    unit: 'điểm',
    kind: 'number',
  },
  parameter('REPUTATION_MAX_POINTS', 'points', 'Điểm tối đa', 'điểm'),
  parameter(
    'REPUTATION_CLEAN_CHECKIN_POINTS',
    'points',
    'Cộng mỗi lượt ra đúng quy định',
    'điểm',
    'Không qua đêm và không ghi nợ.',
  ),
  parameter(
    'REPUTATION_CLEAN_DAILY_CAP',
    'points',
    'Số lượt được cộng mỗi ngày',
    'lượt',
  ),
  parameter('REPUTATION_OVERNIGHT_POINTS', 'points', 'Gửi xe qua đêm', 'điểm'),
  parameter(
    'REPUTATION_PENALTY_MINOR',
    'points',
    'Vi phạm mức 1 (nhẹ)',
    'điểm',
  ),
  parameter(
    'REPUTATION_PENALTY_MODERATE',
    'points',
    'Vi phạm mức 2 (trung bình)',
    'điểm',
  ),
  parameter(
    'REPUTATION_PENALTY_SEVERE',
    'points',
    'Vi phạm mức 3 (nghiêm trọng)',
    'điểm',
  ),
  parameter('REPUTATION_PENALTY_FRAUD', 'points', 'Nghi vấn gian lận', 'điểm'),
  {
    ...parameter(
      'PARKING_AUTO_PENALTY',
      'points',
      'Tự động trừ điểm khi đậu xe sai vị trí',
      '',
      'Tắt: hết thời gian chỉnh xe, vi phạm chờ bảo vệ xác nhận rồi mới trừ điểm.',
    ),
    kind: 'boolean',
    defaultValue: 0,
  },
  parameter(
    'REPUTATION_SUMMARY_WINDOW_DAYS',
    'points',
    'Số ngày thống kê vi phạm trên app',
    'ngày',
  ),

  parameter(
    'REPUTATION_EXCELLENT_THRESHOLD',
    'tiers',
    'Điểm tối thiểu',
    'điểm',
  ),
  parameter('REPUTATION_GOOD_THRESHOLD', 'tiers', 'Điểm tối thiểu', 'điểm'),
  parameter(
    'REPUTATION_IMPROVEMENT_THRESHOLD',
    'tiers',
    'Điểm tối thiểu',
    'điểm',
  ),
  parameter(
    'REPUTATION_RESTRICTED_THRESHOLD',
    'tiers',
    'Điểm tối thiểu',
    'điểm',
  ),
  ...tier('REPUTATION_FEE_DISCOUNT', '%', 'Giảm phí lượt'),
  ...tier('REPUTATION_PACKAGE_DISCOUNT', '%', 'Giảm giá gói'),
  ...tier('REPUTATION_DEBT_LIMIT', 'đ', 'Hạn mức ghi nợ'),

  parameter('MIN_TOPUP_AMOUNT', 'wallet', 'Nạp ví tối thiểu', 'đ'),
  parameter('MAX_TOPUP_AMOUNT', 'wallet', 'Nạp ví tối đa', 'đ'),
  parameter('RENEW_WINDOW_DAYS', 'wallet', 'Cho gia hạn khi gói còn', 'ngày'),
  parameter(
    'AUTO_RENEW_GRACE_HOURS',
    'wallet',
    'Thời gian tự gia hạn sau khi hết gói',
    'giờ',
  ),
  {
    ...parameter(
      'PACKAGE_REFUND_WINDOW_HOURS',
      'wallet',
      'Cho hủy gói và hoàn tiền trong',
      'giờ',
      'Tính từ lúc mua gói.',
    ),
    defaultValue: 48,
    min: 0,
    max: 8760,
  },
  {
    ...parameter(
      'PACKAGE_REFUND_ALLOW_IF_USED',
      'wallet',
      'Cho hoàn tiền gói đã dùng để gửi xe',
      '',
    ),
    kind: 'boolean',
    defaultValue: 0,
  },
];
