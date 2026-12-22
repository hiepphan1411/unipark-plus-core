import { IsNull, MoreThan, QueryFailedError } from 'typeorm';
import { PricingRuleStatus } from './pricing-rule.dto';
import { PricingService } from './pricing.service';
import {
  PRICING_EFFECTIVE_FROM_INDEX,
  PricingRuleEntity,
} from '../../data-access/pricing-rule.entity';

const now = new Date('2026-12-10T08:00:00+07:00');
const newRule = {
  name: 'Biểu giá tháng 12',
  basePrice: 5000,
  overnightPenalty: 15000,
  effectiveFrom: '2026-12-10T09:00:00+07:00',
};

function buildRule(
  overrides: Partial<PricingRuleEntity> = {},
): PricingRuleEntity {
  return Object.assign(new PricingRuleEntity(), {
    id: 1,
    name: 'Biểu giá ban đầu',
    effectiveFrom: new Date('2026-12-09T08:00:00+07:00'),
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
  let repo: {
    findOne: jest.Mock;
    find: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    delete: jest.Mock;
  };

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(now);
    repo = {
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn(buildRule),
      save: jest.fn((rule: PricingRuleEntity) => Promise.resolve(rule)),
      delete: jest.fn(),
    };
    service = new PricingService(repo as never);
  });

  afterEach(() => jest.useRealTimers());

  describe('khởi tạo biểu giá khi đồng bộ schema ở môi trường dev', () => {
    function setup(synchronize = true) {
      const db = {
        ...repo,
        manager: { connection: { options: { synchronize } } },
        existsBy: jest.fn().mockResolvedValue(false),
        update: jest.fn(),
        insert: jest.fn(),
      };
      return { db, pricing: new PricingService(db as never) };
    }

    it('để migration xử lý khi không bật synchronize', async () => {
      const { db, pricing } = setup(false);
      await pricing.onModuleInit();
      expect(db.existsBy).not.toHaveBeenCalled();
    });

    it('giữ nguyên lịch nếu đã có giá đang áp dụng', async () => {
      const { db, pricing } = setup();
      db.existsBy.mockResolvedValue(true);
      await pricing.onModuleInit();
      expect(db.update).not.toHaveBeenCalled();
      expect(db.insert).not.toHaveBeenCalled();
    });

    it('chỉ thêm thời điểm hiệu lực cho dòng giá cũ có id nhỏ nhất', async () => {
      const { db, pricing } = setup();
      db.findOne.mockResolvedValue(buildRule({ id: 8, effectiveFrom: null }));
      await pricing.onModuleInit();
      expect(db.findOne).toHaveBeenCalledWith({
        where: { effectiveFrom: IsNull() },
        order: { id: 'ASC' },
      });
      expect(db.update).toHaveBeenCalledWith(
        { id: 8, effectiveFrom: IsNull() },
        { effectiveFrom: now },
      );
      expect(db.insert).not.toHaveBeenCalled();
    });

    it('khởi tạo giá mặc định khi chưa có dữ liệu', async () => {
      const { db, pricing } = setup();
      db.findOne.mockResolvedValue(null);
      await pricing.onModuleInit();
      expect(db.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          basePrice: '3000.00',
          overnightPenalty: '15000.00',
          effectiveFrom: now,
        }),
      );
    });
  });

  it('xác định trạng thái bằng cùng một thời điểm, kể cả giá cũ thiếu mốc áp dụng', async () => {
    repo.find.mockResolvedValue([
      buildRule({
        id: 5,
        effectiveFrom: new Date('2026-12-10T10:00:00+07:00'),
      }),
      buildRule({ id: 4, effectiveFrom: new Date(newRule.effectiveFrom) }),
      buildRule({ id: 3, effectiveFrom: now }),
      buildRule({ id: 2 }),
      buildRule({ id: 1, effectiveFrom: null }),
    ]);

    expect(
      (await service.getPricingRules()).map(({ id, status }) => [id, status]),
    ).toEqual([
      [5, PricingRuleStatus.SCHEDULED],
      [4, PricingRuleStatus.SCHEDULED],
      [3, PricingRuleStatus.ACTIVE],
      [2, PricingRuleStatus.SUPERSEDED],
      [1, PricingRuleStatus.SUPERSEDED],
    ]);
    expect(repo.find).toHaveBeenCalledWith({
      order: { effectiveFrom: { direction: 'DESC', nulls: 'LAST' }, id: 'ASC' },
    });
  });

  it('tạo biểu giá cho một mốc tương lai', async () => {
    await expect(service.createPricingRule(newRule)).resolves.toMatchObject({
      name: newRule.name,
      basePrice: 5000,
      overnightPenalty: 15000,
      effectiveFrom: new Date(newRule.effectiveFrom),
      status: PricingRuleStatus.SCHEDULED,
    });
    expect(repo.save).toHaveBeenCalledTimes(1);
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        basePrice: '5000.00',
        overnightPenalty: '15000.00',
      }),
    );
  });

  it.each(['2026-12-10T07:59:59.999+07:00', '2026-12-10T08:00:00+07:00'])(
    'từ chối mốc không nằm trong tương lai (%s)',
    async (effectiveFrom) => {
      await expect(
        service.createPricingRule({ ...newRule, effectiveFrom }),
      ).rejects.toMatchObject({ status: 400 });
      expect(repo.save).not.toHaveBeenCalled();
    },
  );

  it('trả 409 khi trùng mốc với biểu giá khác', async () => {
    repo.save.mockRejectedValue(
      new QueryFailedError(
        '',
        [],
        Object.assign(new Error(), {
          code: '23505',
          constraint: PRICING_EFFECTIVE_FROM_INDEX,
        }),
      ),
    );
    await expect(service.createPricingRule(newRule)).rejects.toMatchObject({
      status: 409,
    });
  });

  describe('cancelPricingRule', () => {
    it('chỉ xoá khi mốc áp dụng còn ở tương lai', async () => {
      repo.findOne.mockResolvedValue(
        buildRule({ id: 4, effectiveFrom: new Date(newRule.effectiveFrom) }),
      );
      repo.delete.mockResolvedValue({ affected: 1 });
      await expect(service.cancelPricingRule(4)).resolves.toMatchObject({
        id: 4,
      });
      expect(repo.delete).toHaveBeenCalledWith({
        id: 4,
        effectiveFrom: MoreThan(now),
      });
    });

    it('trả 409 khi biểu giá đã áp dụng', async () => {
      repo.findOne.mockResolvedValue(buildRule());
      repo.delete.mockResolvedValue({ affected: 0 });
      await expect(service.cancelPricingRule(1)).rejects.toMatchObject({
        status: 409,
      });
    });

    it('trả 404 khi không có biểu giá', async () => {
      repo.findOne.mockResolvedValue(null);
      await expect(service.cancelPricingRule(99)).rejects.toMatchObject({
        status: 404,
      });
      expect(repo.delete).not.toHaveBeenCalled();
    });
  });

  describe('calculateCharge', () => {
    // Mốc giờ ghi kèm +07:00 để test không phụ thuộc múi giờ máy chạy
    const at = (iso: string) => new Date(`${iso}+07:00`);

    beforeEach(() => {
      repo.findOne.mockResolvedValue(
        buildRule({ id: 7, basePrice: '3000.00' }),
      );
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
        pricingRuleId: 7,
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
        pricingRuleId: 7,
      });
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

    it('chặn tính phí khi thiếu biểu giá ban đầu', async () => {
      repo.findOne.mockResolvedValue(null);
      await expect(
        service.calculateFee(
          at('2026-09-20T20:00:00'),
          at('2026-09-21T07:00:00'),
        ),
      ).rejects.toMatchObject({ status: 503 });
    });

    describe('đổi giá khi xe còn trong bãi', () => {
      const changeAt = at('2026-12-10T08:00:00');
      const oldRule = buildRule({
        id: 1,
        basePrice: '3000.00',
        effectiveFrom: at('2026-12-01T00:00:00'),
      });
      const raisedRule = buildRule({
        id: 2,
        basePrice: '5000.00',
        effectiveFrom: changeAt,
      });

      beforeEach(() => {
        jest.setSystemTime(at('2026-12-10T09:00:00'));
        // Mô phỏng ORDER BY effectiveFrom + điều kiện <= mốc truyền vào
        repo.findOne.mockImplementation(
          ({
            where,
            order,
          }: {
            where: { effectiveFrom: { value: Date } };
            order: { effectiveFrom: 'ASC' | 'DESC' };
          }) => {
            const matched = [oldRule, raisedRule].filter(
              (rule) => rule.effectiveFrom! <= where.effectiveFrom.value,
            );
            const index =
              order.effectiveFrom === 'DESC' ? matched.length - 1 : 0;
            return Promise.resolve(matched[index] ?? null);
          },
        );
      });

      it.each([
        ['vào trước mốc đổi giá: giá cũ', '2026-12-10T07:59:59', 3000, 1],
        ['vào đúng mốc đổi giá: giá mới', '2026-12-10T08:00:00', 5000, 2],
        ['vào sau mốc đổi giá: giá mới', '2026-12-10T08:30:00', 5000, 2],
        [
          'vào trước khi có lịch giá: giá sớm nhất',
          '2026-11-30T09:00:00',
          3000,
          1,
        ],
      ])('%s', async (_name, entry, baseFee, pricingRuleId) => {
        await expect(
          service.calculateCharge(at(entry), at('2026-12-10T09:00:00')),
        ).resolves.toMatchObject({ baseFee, pricingRuleId });
      });
    });
  });
});
