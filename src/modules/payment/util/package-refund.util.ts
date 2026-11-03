import Decimal from 'decimal.js';
import {
  CANCELLATION_FEE_PERCENT,
  FULL_REFUND_WINDOW_HOURS,
  MIN_REFUNDABLE_REMAINING_DAYS,
} from './payment.constants';

/**
 * Chính sách hoàn tiền khi hủy một lần mua gói tháng (một bản ghi user_packages):
 *
 *  1. NOT_STARTED - gói mua nối tiếp, chưa tới ngày bắt đầu: hoàn 100%.
 *  2. FULL_WINDOW - hủy trong FULL_REFUND_WINDOW_HOURS giờ kể từ lúc mua VÀ chưa có lượt gửi
 *     xe nào kể từ khi gói có hiệu lực: hoàn 100%.
 *  3. PRORATED    - còn lại: hoàn theo số ngày TRÒN chưa dùng, trừ CANCELLATION_FEE_PERCENT% phí:
 *       hoàn = giá đã trả × ngày còn lại / tổng số ngày × (100 - phí)%, làm tròn XUỐNG đến đồng.
 *  4. NONE        - còn dưới MIN_REFUNDABLE_REMAINING_DAYS ngày tròn: không hoàn.
 *
 * Mọi phép tính tiền dùng Decimal (không dùng number) và làm tròn xuống: hệ thống không bao
 * giờ hoàn nhiều hơn số đã thu, và không hoàn vượt giá đã trả.
 */

export enum RefundTier {
  NOT_STARTED = 'NOT_STARTED',
  FULL_WINDOW = 'FULL_WINDOW',
  PRORATED = 'PRORATED',
  NONE = 'NONE',
}

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

export interface RefundInput {
  /** Số tiền thực trả lúc mua. */
  pricePaid: Decimal.Value;
  purchasedAt: Date;
  /** Bắt đầu hiệu lực (gói nối tiếp bắt đầu sau gói trước). */
  startsAt: Date;
  expiresAt: Date;
  /** Số lượt gửi xe kể từ khi gói có hiệu lực tới lúc hủy. */
  sessionsUsed: number;
  now: Date;
}

export interface RefundQuote {
  tier: RefundTier;
  refundAmount: Decimal;
  /** Tổng số ngày của gói (theo khoảng startsAt → expiresAt). */
  totalDays: number;
  /** Số ngày tròn chưa dùng tính tới lúc hủy. */
  remainingDays: number;
}

export interface CancellationPolicy {
  fullRefundWindowHours: number;
  cancellationFeePercent: number;
  minRefundableRemainingDays: number;
}
export const DEFAULT_CANCELLATION_POLICY: CancellationPolicy = {
  fullRefundWindowHours: FULL_REFUND_WINDOW_HOURS,
  cancellationFeePercent: CANCELLATION_FEE_PERCENT,
  minRefundableRemainingDays: MIN_REFUNDABLE_REMAINING_DAYS,
};

export function calculatePackageRefund(
  input: RefundInput,
  policy: CancellationPolicy = DEFAULT_CANCELLATION_POLICY,
): RefundQuote {
  const price = new Decimal(input.pricePaid);
  const now = input.now.getTime();
  const startsAt = input.startsAt.getTime();
  const expiresAt = input.expiresAt.getTime();
  const totalDays = Math.max(
    1,
    Math.round((expiresAt - startsAt) / MS_PER_DAY),
  );

  if (now < startsAt) {
    return {
      tier: RefundTier.NOT_STARTED,
      refundAmount: price,
      totalDays,
      remainingDays: totalDays,
    };
  }

  const remainingDays = Math.max(
    0,
    Math.min(totalDays, Math.floor((expiresAt - now) / MS_PER_DAY)),
  );
  const withinWindow =
    now - input.purchasedAt.getTime() <=
    policy.fullRefundWindowHours * MS_PER_HOUR;

  if (withinWindow && input.sessionsUsed === 0) {
    return {
      tier: RefundTier.FULL_WINDOW,
      refundAmount: price,
      totalDays,
      remainingDays,
    };
  }

  if (remainingDays < policy.minRefundableRemainingDays) {
    return {
      tier: RefundTier.NONE,
      refundAmount: new Decimal(0),
      totalDays,
      remainingDays,
    };
  }

  const refund = price
    .mul(remainingDays)
    .div(totalDays)
    .mul(100 - policy.cancellationFeePercent)
    .div(100)
    .floor();

  return {
    tier: RefundTier.PRORATED,
    refundAmount: Decimal.min(refund, price),
    totalDays,
    remainingDays,
  };
}
