import { ConflictException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { PricingService } from './pricing.service';
import {
  PRICING_VEHICLE_TYPE_UNIQUE_INDEX,
  PricingRuleEntity,
} from '../../data-access/pricing-rule.entity';

function buildRule(
  overrides: Partial<PricingRuleEntity> = {},
): PricingRuleEntity {
  return Object.assign(new PricingRuleEntity(), {
    id: 1,
    vehicleType: 'motorcycle',
    basePrice: '5000.00',
    overnightPenalty: '15000.00',
    maxHours: 4,
    overtimeFee: '2000.00',
    nightPrice: '7000.00',
    nightStartHour: 22,
    nightEndHour: 6,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
}

describe('PricingService', () => {
  let service: PricingService;
  let repo: { count: jest.Mock; find: jest.Mock };

  beforeEach(() => {
    repo = { count: jest.fn(), find: jest.fn() };
    service = new PricingService(repo as never);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('updatePrimaryRule lưu tiền dạng chuỗi hai số lẻ, chỉ đổi trường được gửi', async () => {
    const save = jest.fn((rule: PricingRuleEntity) => Promise.resolve(rule));
    repo.find.mockResolvedValue([buildRule()]);
    const saved = await new PricingService({
      ...repo,
      save,
    } as never).updatePrimaryRule({ basePrice: 4000 });

    expect(saved.basePrice).toBe('4000.00');
    expect(saved.overnightPenalty).toBe('15000.00');
  });

  describe('calculateCharge', () => {
    // Mốc giờ ghi kèm +07:00 để test không phụ thuộc múi giờ máy chạy
    const at = (iso: string) => new Date(`${iso}+07:00`);

    beforeEach(() => {
      repo.count.mockResolvedValue(1);
      repo.find.mockResolvedValue([
        buildRule({ basePrice: '3000.00', overnightPenalty: '15000.00' }),
      ]);
    });

    it('trong ngày: phí phẳng 1 lượt, dù gửi lâu', async () => {
      await expect(
        service.calculateCharge(
          at('2026-09-20T07:00:00'),
          at('2026-09-20T23:30:00'),
        ),
      ).resolves.toEqual({
        baseFee: 3000,
        overnightPenalty: 0,
        isOvernight: false,
        total: 3000,
        pricingRuleId: 1,
      });
    });

    it('còn trong bãi lúc 0h: cộng phạt qua đêm', async () => {
      await expect(
        service.calculateCharge(
          at('2026-09-20T20:00:00'),
          at('2026-09-21T07:00:00'),
        ),
      ).resolves.toEqual({
        baseFee: 3000,
        overnightPenalty: 15000,
        isOvernight: true,
        total: 18000,
        pricingRuleId: 1,
      });
    });

    it('bảng giá trống: dùng giá mặc định, không gắn dòng giá nào', async () => {
      repo.count.mockResolvedValue(0);
      repo.find.mockResolvedValue([]);
      const charge = await service.calculateCharge(
        at('2026-09-20T07:00:00'),
        at('2026-09-20T09:00:00'),
      );
      expect(charge.baseFee).toBe(3000);
      expect(charge.pricingRuleId).toBeNull();
    });

    it('tính ngày theo giờ Việt Nam, không theo UTC', async () => {
      // 23:30 và 06:00 giờ VN cùng rơi vào 1 ngày UTC (16:30Z / 23:00Z) nhưng khác ngày ở VN
      const charge = await service.calculateCharge(
        at('2026-09-20T23:30:00'),
        at('2026-09-21T06:00:00'),
      );
      expect(charge.isOvernight).toBe(true);
    });

    it('gửi rồi lấy trước 0h cùng ngày: không phạt', async () => {
      const charge = await service.calculateCharge(
        at('2026-09-20T00:05:00'),
        at('2026-09-20T23:59:00'),
      );
      expect(charge.isOvernight).toBe(false);
    });

    it('calculateFee trả tổng phí', async () => {
      await expect(
        service.calculateFee(
          at('2026-09-20T20:00:00'),
          at('2026-09-21T07:00:00'),
        ),
      ).resolves.toBe(18000);
    });

    it('bảng giá rỗng: dùng giá mặc định 3.000đ/lượt, phạt 15.000đ', async () => {
      repo.count.mockResolvedValue(0);
      await expect(
        service.calculateFee(
          at('2026-09-20T20:00:00'),
          at('2026-09-21T07:00:00'),
        ),
      ).resolves.toBe(18000);
    });
  });

  describe('mỗi loại xe một dòng giá', () => {
    const duplicate = new QueryFailedError(
      'INSERT',
      [],
      Object.assign(new Error('duplicate key'), {
        code: '23505',
        constraint: PRICING_VEHICLE_TYPE_UNIQUE_INDEX,
      }),
    );
    let save: jest.Mock;
    let uniqueService: PricingService;

    beforeEach(() => {
      save = jest.fn((rule: PricingRuleEntity) => Promise.resolve(rule));
      uniqueService = new PricingService({
        create: jest.fn((data: Partial<PricingRuleEntity>) => data),
        findOne: jest.fn().mockResolvedValue({ id: 1, vehicleType: 'car' }),
        save,
      } as never);
    });

    it('thêm loại xe mới thì lưu bình thường', async () => {
      await expect(
        uniqueService.createPricingRule({
          vehicleType: 'motorcycle',
          basePrice: '3000.00',
        }),
      ).resolves.toMatchObject({ vehicleType: 'motorcycle' });
    });

    it('thêm loại xe đã có giá thì báo 409', async () => {
      save.mockRejectedValue(duplicate);

      await expect(
        uniqueService.createPricingRule({ vehicleType: 'motorcycle' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('đổi sang loại xe đã có giá thì báo 409', async () => {
      save.mockRejectedValue(duplicate);

      await expect(
        uniqueService.updatePricingRule(1, { vehicleType: 'motorcycle' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });
});
