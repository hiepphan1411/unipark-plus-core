import { Test, TestingModule } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { ROLES_KEY } from '../../../../common/decorators/roles.decorator';
import { UserRole } from '../../../auth/util/auth.constants';
import { PricingController } from './pricing.controller';
import { CreatePricingRuleDto } from './pricing-rule.dto';
import { PricingNoticeService } from './pricing-notice.service';
import { PricingService } from './pricing.service';
import { SystemService } from '../../../system/feature/system/system.service';

describe('PricingController', () => {
  let controller: PricingController;
  const createPricingRule = jest.fn();
  const cancelPricingRule = jest.fn();
  const record = jest.fn();
  const announceScheduled = jest.fn();
  const announceCancelled = jest.fn();

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PricingController],
      providers: [
        {
          provide: PricingService,
          useValue: {
            getPricingRules: jest.fn(),
            getActivePricingRule: jest.fn(),
            createPricingRule,
            cancelPricingRule,
          },
        },
        { provide: SystemService, useValue: { record } },
        {
          provide: PricingNoticeService,
          useValue: { announceScheduled, announceCancelled },
        },
      ],
    }).compile();

    controller = module.get<PricingController>(PricingController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('ghi nhật ký ai lên lịch giá, mức giá và mốc áp dụng', async () => {
    createPricingRule.mockResolvedValue({
      id: 9,
      name: 'QĐ 12',
      basePrice: 5000,
      overnightPenalty: 15000,
    });
    await controller.createPricingRule(
      {
        name: 'QĐ 12',
        basePrice: 5000,
        overnightPenalty: 15000,
        effectiveFrom: '2027-01-01T08:00:00+07:00',
      },
      { userId: 3, role: UserRole.ADMIN } as never,
    );
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 3,
        message: expect.stringMatching(
          /#9 "QĐ 12".*5000đ.*08:00.*2027/,
        ) as string,
      }),
    );
    expect(announceScheduled).toHaveBeenCalledWith(
      expect.objectContaining({ id: 9 }),
    );
  });

  it('huỷ lịch: ghi nhật ký rồi báo tin huỷ', async () => {
    const rule = {
      id: 9,
      name: 'QĐ 12',
      basePrice: 5000,
      overnightPenalty: 15000,
      effectiveFrom: new Date('2027-01-01T08:00:00+07:00'),
    };
    cancelPricingRule.mockResolvedValue(rule);
    await controller.cancelPricingRule(9, {
      userId: 3,
      role: UserRole.ADMIN,
    } as never);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringMatching(/huỷ lịch.*#9.*2027/) as string,
      }),
    );
    expect(announceCancelled).toHaveBeenCalledWith(rule);
  });

  it('huỷ thất bại thì không ghi nhật ký, không báo tin', async () => {
    record.mockClear();
    announceCancelled.mockClear();
    cancelPricingRule.mockRejectedValue(new Error('409'));
    await expect(
      controller.cancelPricingRule(9, { userId: 3 } as never),
    ).rejects.toThrow('409');
    expect(record).not.toHaveBeenCalled();
    expect(announceCancelled).not.toHaveBeenCalled();
  });

  it('chỉ admin được lên lịch, huỷ và endpoint cũ trả 405', () => {
    expect(
      Reflect.getMetadata(
        ROLES_KEY,
        PricingController.prototype.createPricingRule,
      ),
    ).toEqual([UserRole.ADMIN]);
    expect(
      Reflect.getMetadata(
        ROLES_KEY,
        PricingController.prototype.cancelPricingRule,
      ),
    ).toEqual([UserRole.ADMIN]);
    expect(() => controller.updatePricingRule()).toThrow(
      'Hãy lên lịch bằng cách thêm biểu giá mới.',
    );
  });
});

describe('CreatePricingRuleDto', () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  const payload = {
    name: ' Biểu giá mới ',
    basePrice: 0,
    overnightPenalty: 1_000_000,
    effectiveFrom: '2027-01-01T08:00:00+07:00',
  };
  const validate = (overrides: Partial<typeof payload>) =>
    pipe.transform(
      { ...payload, ...overrides },
      { type: 'body', metatype: CreatePricingRuleDto },
    );

  it('đọc đúng giờ có múi giờ và bỏ khoảng trắng thừa của tên', async () => {
    await expect(validate({})).resolves.toMatchObject({
      ...payload,
      name: 'Biểu giá mới',
    });
  });

  it.each([
    { effectiveFrom: '2027-01-01T08:00:00' },
    { effectiveFrom: '2027-02-30T08:00:00+07:00' },
    { effectiveFrom: '2027-01-01' },
    { name: '   ' },
    { basePrice: 1.5 },
    { overnightPenalty: 1_000_001 },
  ])('từ chối dữ liệu không hợp lệ %j', async (overrides) => {
    await expect(validate(overrides)).rejects.toMatchObject({ status: 400 });
  });
});
