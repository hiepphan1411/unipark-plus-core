import { calculatePackageRefund, RefundTier } from './package-refund.util';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = new Date('2026-10-10T08:00:00.000Z');

/** Gói 30 ngày giá 50.000đ bắt đầu ngay lúc mua, mua cách NOW `boughtAgoMs`. */
function activePackage(boughtAgoMs: number, sessionsUsed = 0) {
  const purchasedAt = new Date(NOW.getTime() - boughtAgoMs);
  return {
    pricePaid: '50000.00',
    purchasedAt,
    startsAt: purchasedAt,
    expiresAt: new Date(purchasedAt.getTime() + 30 * DAY),
    sessionsUsed,
    now: NOW,
  };
}

describe('calculatePackageRefund', () => {
  it('gói mua nối tiếp chưa bắt đầu: hoàn 100% dù đã mua lâu', () => {
    const quote = calculatePackageRefund({
      pricePaid: '50000.00',
      purchasedAt: new Date(NOW.getTime() - 5 * DAY),
      startsAt: new Date(NOW.getTime() + 3 * DAY),
      expiresAt: new Date(NOW.getTime() + 33 * DAY),
      sessionsUsed: 4,
      now: NOW,
    });
    expect(quote.tier).toBe(RefundTier.NOT_STARTED);
    expect(quote.refundAmount.toFixed(2)).toBe('50000.00');
  });

  it('hủy trong 24 giờ và chưa gửi xe: hoàn 100%', () => {
    const quote = calculatePackageRefund(activePackage(23 * HOUR));
    expect(quote.tier).toBe(RefundTier.FULL_WINDOW);
    expect(quote.refundAmount.toFixed(2)).toBe('50000.00');
  });

  it('đúng mốc 24 giờ vẫn còn trong khung hoàn 100%', () => {
    expect(calculatePackageRefund(activePackage(24 * HOUR)).tier).toBe(
      RefundTier.FULL_WINDOW,
    );
  });

  it('trong 24 giờ nhưng đã gửi xe 1 lượt: hoàn theo ngày còn lại, trừ 20% phí', () => {
    const quote = calculatePackageRefund(activePackage(2 * HOUR, 1));
    expect(quote.tier).toBe(RefundTier.PRORATED);
    // còn 29 ngày tròn: 50.000 × 29/30 × 80% = 38.666,67 -> làm tròn xuống 38.666
    expect(quote.remainingDays).toBe(29);
    expect(quote.refundAmount.toFixed(2)).toBe('38666.00');
  });

  it('quá 24 giờ, chưa gửi xe lượt nào: vẫn chỉ hoàn theo ngày còn lại', () => {
    const quote = calculatePackageRefund(activePackage(10 * DAY));
    expect(quote.tier).toBe(RefundTier.PRORATED);
    // còn đúng 20 ngày: 50.000 × 20/30 × 80% = 26.666,67 -> 26.666
    expect(quote.remainingDays).toBe(20);
    expect(quote.refundAmount.toFixed(2)).toBe('26666.00');
  });

  it('chỉ đếm ngày TRÒN còn lại: còn 20 ngày 23 giờ vẫn tính 20 ngày', () => {
    const quote = calculatePackageRefund(activePackage(9 * DAY + 1 * HOUR));
    expect(quote.remainingDays).toBe(20);
  });

  it('còn dưới 1 ngày: không hoàn', () => {
    const quote = calculatePackageRefund(activePackage(29 * DAY + 2 * HOUR));
    expect(quote.tier).toBe(RefundTier.NONE);
    expect(quote.refundAmount.toFixed(2)).toBe('0.00');
  });

  it('không bao giờ hoàn vượt số tiền đã trả và luôn là số đồng chẵn', () => {
    for (let hours = 25; hours < 30 * 24; hours += 7) {
      const quote = calculatePackageRefund({
        ...activePackage(hours * HOUR, 3),
        pricePaid: '99999.99',
      });
      expect(quote.refundAmount.lessThanOrEqualTo('99999.99')).toBe(true);
      expect(quote.refundAmount.isInteger()).toBe(true);
    }
  });

  it('tính trên giá thực trả, không phụ thuộc giá gói hiện tại', () => {
    const quote = calculatePackageRefund({
      ...activePackage(10 * DAY),
      pricePaid: '45000.00',
    });
    // 45.000 × 20/30 × 80% = 24.000
    expect(quote.refundAmount.toFixed(2)).toBe('24000.00');
  });

  it('applies a changed full-refund window inclusively at its new boundary', () => {
    const policy = {
      fullRefundWindowHours: 48,
      cancellationFeePercent: 20,
      minRefundableRemainingDays: 1,
    };
    expect(calculatePackageRefund(activePackage(48 * HOUR), policy).tier).toBe(
      RefundTier.FULL_WINDOW,
    );
    expect(
      calculatePackageRefund(activePackage(48 * HOUR + 1), policy).tier,
    ).toBe(RefundTier.PRORATED);
  });
  it('applies a changed fee and minimum remaining days without changing Decimal rounding', () => {
    const policy = {
      fullRefundWindowHours: 0,
      cancellationFeePercent: 10,
      minRefundableRemainingDays: 2,
    };
    const quote = calculatePackageRefund(activePackage(10 * DAY), policy);
    expect(quote.refundAmount.toString()).toBe('30000');
    expect(calculatePackageRefund(activePackage(29 * DAY), policy).tier).toBe(
      RefundTier.NONE,
    );
  });
});
