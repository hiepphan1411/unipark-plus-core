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
  FULL_REFUND_WINDOW_HOURS,
  CANCELLATION_FEE_PERCENT,
  MIN_REFUNDABLE_REMAINING_DAYS,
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
    fullRefundWindowHours: number(
      'FULL_REFUND_WINDOW_HOURS',
      FULL_REFUND_WINDOW_HOURS,
      0,
      'Số giờ kể từ lúc mua được hủy gói và hoàn 100% khi chưa có lượt gửi xe; đúng tại mốc giờ vẫn được xét. Khác luồng yêu cầu hoàn tiền PACKAGE_REFUND_WINDOW_HOURS.',
      2_400_000_000,
    ),
    cancellationFeePercent: number(
      'CANCELLATION_FEE_PERCENT',
      CANCELLATION_FEE_PERCENT,
      0,
      'Phần trăm phí hủy trừ trên số tiền tương ứng các ngày tròn còn lại, từ 0 đến 100. Không áp dụng cho gói chưa bắt đầu hoặc đủ điều kiện hoàn 100%.',
      100,
    ),
    minRefundableRemainingDays: number(
      'MIN_REFUNDABLE_REMAINING_DAYS',
      MIN_REFUNDABLE_REMAINING_DAYS,
      1,
      'Số ngày tròn chưa sử dụng tối thiểu để được hoàn tiền theo tỷ lệ khi hủy gói. Ít hơn mốc này thì không có khoản hoàn theo tỷ lệ; không thay tiền đã hoàn.',
      100_000_000,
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
