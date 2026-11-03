import {
  defineRuntimePolicy,
  jsonArrayParameter,
  numberParameter,
  PolicyValues,
} from '../../system/util/runtime-parameter.policy';
import {
  DIEM_ANH_HUONG,
  ReputationEventType,
  ReputationStatusLabel,
  SUMMARY_WINDOW_DAYS,
} from './reputation.constants';

export interface PenaltyRule {
  eventType: ReputationEventType;
  points: number;
}
const PENALTY_EVENTS = [
  ReputationEventType.VIOLATION_MINOR,
  ReputationEventType.VIOLATION_MODERATE,
  ReputationEventType.VIOLATION_SEVERE,
  ReputationEventType.FRAUD_SUSPECTED,
];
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
export const REPUTATION_POLICY = defineRuntimePolicy(
  {
    penaltyRules: jsonArrayParameter<PenaltyRule>({
      tag: 'REPUTATION_PENALTY_RULES',
      module: 'reputation',
      defaultValue: PENALTY_EVENTS.map((eventType) => ({
        eventType,
        points: DIEM_ANH_HUONG[eventType],
      })),
      description:
        'Mảng JSON điểm trừ gồm đúng 4 mục eventType/points: VIOLATION_MINOR, VIOLATION_MODERATE, VIOLATION_SEVERE, FRAUD_SUSPECTED. points là số nguyên âm hoặc 0; không lặp loại. Ví dụ [{"eventType":"VIOLATION_MINOR","points":-3},...]. Áp dụng sự kiện mới, không tính lại lịch sử hoặc điểm hoàn khiếu nại.',
      validate(value: unknown): asserts value is PenaltyRule[] {
        if (!Array.isArray(value) || value.length !== PENALTY_EVENTS.length)
          throw Error(
            'REPUTATION_PENALTY_RULES phải là mảng JSON gồm đủ 4 loại vi phạm/nghi vấn gian lận.',
          );
        const seen = new Set<string>();
        for (const entry of value as unknown[]) {
          if (
            typeof entry !== 'object' ||
            entry === null ||
            Array.isArray(entry)
          )
            throw Error(
              'Mỗi mục điểm trừ phải là đối tượng {eventType, points}.',
            );
          const item = entry as Record<string, unknown>;
          if (
            Object.keys(item).length !== 2 ||
            !PENALTY_EVENTS.includes(item.eventType as ReputationEventType) ||
            seen.has(item.eventType as string) ||
            !Number.isSafeInteger(item.points) ||
            Number(item.points) > 0 ||
            Number(item.points) < -2147483647
          )
            throw Error(
              'Điểm trừ cần đúng loại sự kiện, không trùng, points là số nguyên từ -2147483647 đến 0.',
            );
          seen.add(item.eventType as string);
        }
      },
    }),
    cleanCheckinPoints: number(
      'REPUTATION_CLEAN_CHECKIN_POINTS',
      DIEM_ANH_HUONG.CHECKIN_CLEAN,
      0,
      'Số điểm thưởng khi ghi nhận một lượt gửi xe đúng quy định; số nguyên không âm. Chỉ áp dụng sự kiện mới, không cộng lại lịch sử.',
    ),
    excellentThreshold: number(
      'REPUTATION_EXCELLENT_THRESHOLD',
      90,
      0,
      'Điểm tối thiểu để xếp loại Xuất sắc. Phải lớn hơn ngưỡng Tốt và Cần cải thiện.',
    ),
    goodThreshold: number(
      'REPUTATION_GOOD_THRESHOLD',
      70,
      0,
      'Điểm tối thiểu để xếp loại Tốt, nhỏ hơn ngưỡng Xuất sắc và lớn hơn ngưỡng Cần cải thiện.',
    ),
    improvementThreshold: number(
      'REPUTATION_IMPROVEMENT_THRESHOLD',
      50,
      0,
      'Điểm tối thiểu để xếp loại Cần cải thiện; thấp hơn mốc này là Cảnh báo. Phải nhỏ hơn ngưỡng Tốt.',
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
      'Số ngày gần đây để đếm vi phạm trên chi tiết người dùng của quản trị. Độc lập với cửa sổ tổng quan uy tín.',
      100000000,
    ),
  },
  (values) => {
    if (!(
      values.excellentThreshold > values.goodThreshold &&
      values.goodThreshold > values.improvementThreshold
    ))
      throw Error(
        'Ngưỡng uy tín phải theo thứ tự Xuất sắc > Tốt > Cần cải thiện >= 0.',
      );
  },
);
export type ReputationPolicyValues = PolicyValues<
  typeof REPUTATION_POLICY.definitions
>;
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
    { min: Number.NEGATIVE_INFINITY, label: ReputationStatusLabel.CANH_BAO },
  ];
}
