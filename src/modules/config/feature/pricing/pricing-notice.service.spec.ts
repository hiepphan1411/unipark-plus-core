import { Logger } from '@nestjs/common';
import { UserRole } from '../../../auth/util/auth.constants';
import { PricingNoticeService } from './pricing-notice.service';
import { PricingRuleResponseDto, PricingRuleStatus } from './pricing-rule.dto';

const rule = (
  overrides: Partial<PricingRuleResponseDto> = {},
): PricingRuleResponseDto => ({
  id: 9,
  name: 'QĐ 12',
  basePrice: 5000,
  overnightPenalty: 15000,
  effectiveFrom: new Date('2027-01-01T00:30:00+07:00'),
  status: PricingRuleStatus.SCHEDULED,
  ...overrides,
});

describe('PricingNoticeService', () => {
  const getRuleBefore = jest.fn();
  const sendToRole = jest.fn();
  let service: PricingNoticeService;

  beforeEach(() => {
    jest.resetAllMocks();
    getRuleBefore.mockResolvedValue(rule({ id: 1, basePrice: 3000 }));
    service = new PricingNoticeService(
      { getRuleBefore } as never,
      { sendToRole } as never,
    );
  });

  it('báo giá cũ, giá mới và mốc giờ Việt Nam cho sinh viên, giảng viên', async () => {
    await service.announceScheduled(rule());
    expect(
      sendToRole.mock.calls.map(
        ([params]: [{ role: UserRole }]) => params.role,
      ),
    ).toEqual([UserRole.STUDENT, UserRole.LECTURER]);
    expect(sendToRole).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'PRICING_CHANGED',
        data: { pricingRuleId: '9' },
        body:
          'Từ 00:30 ngày 01/01/2027, phí mỗi lượt đổi từ 3.000đ thành 5.000đ, ' +
          'phí qua đêm giữ nguyên 15.000đ. ' +
          'Xe vào bãi trước thời điểm này vẫn tính theo giá cũ.',
      }),
    );
  });

  it('báo huỷ kèm mức phí vẫn giữ', async () => {
    await service.announceCancelled(rule());
    expect(sendToRole).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Huỷ thay đổi phí gửi xe',
        body: expect.stringContaining('vẫn là 3.000đ mỗi lượt') as string,
      }),
    );
  });

  it('mức phí không đổi thì không gửi', async () => {
    getRuleBefore.mockResolvedValue(rule({ id: 1 }));
    await service.announceScheduled(rule());
    expect(sendToRole).not.toHaveBeenCalled();
  });

  it('gửi lỗi không ném ra ngoài và không chặn tin sau', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
    sendToRole.mockRejectedValueOnce(new Error('DB'));
    await expect(service.announceScheduled(rule())).resolves.toBeUndefined();
    await service.announceCancelled(rule());
    expect(sendToRole).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'Huỷ thay đổi phí gửi xe' }),
    );
  });

  it('tin huỷ luôn đi sau tin đổi giá', async () => {
    void service.announceScheduled(rule());
    await service.announceCancelled(rule());
    expect(
      sendToRole.mock.calls.map(
        ([params]: [{ title: string }]) => params.title,
      ),
    ).toEqual([
      'Thay đổi phí gửi xe',
      'Thay đổi phí gửi xe',
      'Huỷ thay đổi phí gửi xe',
      'Huỷ thay đổi phí gửi xe',
    ]);
  });
});
