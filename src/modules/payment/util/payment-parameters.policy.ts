import {
  defineRuntimePolicy,
  numberParameter,
  PolicyValues,
} from '../../system/util/runtime-parameter.policy';
import {
  MIN_TOPUP_AMOUNT,
  MAX_TOPUP_AMOUNT,
  RENEW_WINDOW_DAYS,
  AUTO_RENEW_GRACE_HOURS,
} from './payment.constants';

const number = (
  tag: string,
  defaultValue: number,
  min: number,
  description: string,
  max?: number,
) =>
  numberParameter({
    tag,
    module: 'payment',
    defaultValue,
    min,
    max,
    description,
  });

export const PAYMENT_POLICY = defineRuntimePolicy(
  {
    minTopupAmount: number(
      'MIN_TOPUP_AMOUNT',
      MIN_TOPUP_AMOUNT,
      1,
      'Số tiền nạp ví nhỏ nhất cho một yêu cầu, đơn vị đồng. Phải lớn hơn 0 và không vượt MAX_TOPUP_AMOUNT; áp dụng cho yêu cầu mới.',
    ),
    maxTopupAmount: number(
      'MAX_TOPUP_AMOUNT',
      MAX_TOPUP_AMOUNT,
      1,
      'Số tiền nạp ví lớn nhất cho một yêu cầu, đơn vị đồng. Không được nhỏ hơn MIN_TOPUP_AMOUNT; không thay số tiền của yêu cầu đã tạo.',
      9_999_999_999_999,
    ),
    renewWindowDays: number(
      'RENEW_WINDOW_DAYS',
      RENEW_WINDOW_DAYS,
      0,
      'Số ngày còn lại tối đa để thông tin gói được đánh dấu có thể gia hạn. Đây là điều kiện hiển thị gia hạn, không phải thời hạn tự gia hạn sau khi hết gói.',
      100_000_000,
    ),
    autoRenewGraceHours: number(
      'AUTO_RENEW_GRACE_HOURS',
      AUTO_RENEW_GRACE_HOURS,
      0,
      'Số giờ kể từ khi gói hết hạn mà tác vụ tự gia hạn còn xét xử lý. Không thay lịch chạy tác vụ và không xử lý lại gói đã được đánh dấu hoàn tất.',
      2_400_000_000,
    ),
  },
  (values) => {
    if (values.minTopupAmount > values.maxTopupAmount) {
      throw new Error('MIN_TOPUP_AMOUNT không được lớn hơn MAX_TOPUP_AMOUNT.');
    }
  },
);

export type PaymentPolicyValues = PolicyValues<
  typeof PAYMENT_POLICY.definitions
>;
