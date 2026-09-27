import { PricingService } from './pricing.service';
import { PricingRuleEntity } from '../../data-access/pricing-rule.entity';

function buildRule(overrides: Partial<PricingRuleEntity> = {}): PricingRuleEntity {
  return Object.assign(new PricingRuleEntity(), {
    id: 1,
    vehicleType: 'motorcycle',
    basePrice: 5000,
    maxHours: 4,
    overtimeFee: 2000,
    nightPrice: 7000,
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

  describe('calculateFee', () => {
    it('tính phí ngày trong hạn maxHours = basePrice', async () => {
      repo.count.mockResolvedValue(1);
      repo.find.mockResolvedValue([buildRule()]);

      // Checkout lúc 10h sáng (ban ngày), gửi 2 tiếng
      const entry = new Date('2026-09-20T08:00:00');
      const exit = new Date('2026-09-20T10:00:00');
      await expect(service.calculateFee(entry, exit)).resolves.toBe(5000);
    });

    it('cộng phí quá giờ khi vượt maxHours', async () => {
      repo.count.mockResolvedValue(1);
      repo.find.mockResolvedValue([buildRule()]);

      // Gửi 6 tiếng, maxHours=4 -> basePrice + 2 * overtimeFee
      const entry = new Date('2026-09-20T08:00:00');
      const exit = new Date('2026-09-20T14:00:00');
      await expect(service.calculateFee(entry, exit)).resolves.toBe(5000 + 2 * 2000);
    });

    it('dùng nightPrice khi checkout trong khung giờ đêm không vắt nửa đêm', async () => {
      repo.count.mockResolvedValue(1);
      repo.find.mockResolvedValue([buildRule({ nightStartHour: 20, nightEndHour: 23 })]);

      const entry = new Date('2026-09-20T19:00:00');
      const exit = new Date('2026-09-20T21:00:00'); // 21h nằm trong [20,23)
      await expect(service.calculateFee(entry, exit)).resolves.toBe(7000);
    });

    it('dùng nightPrice khi khung giờ đêm vắt qua nửa đêm (22 -> 6)', async () => {
      repo.count.mockResolvedValue(1);
      repo.find.mockResolvedValue([buildRule()]); // nightStartHour=22, nightEndHour=6

      const entry = new Date('2026-09-20T23:00:00');
      const exit = new Date('2026-09-21T02:00:00'); // 2h sáng vẫn thuộc khung đêm
      await expect(service.calculateFee(entry, exit)).resolves.toBe(7000);
    });

    it('làm tròn lên và tối thiểu 1 giờ', async () => {
      repo.count.mockResolvedValue(1);
      repo.find.mockResolvedValue([buildRule()]);

      const entry = new Date('2026-09-20T08:00:00');
      const exit = new Date('2026-09-20T08:10:00'); // 10 phút -> vẫn tính 1 giờ
      await expect(service.calculateFee(entry, exit)).resolves.toBe(5000);
    });

    it('dùng dữ liệu demo khi bảng pricing_rules rỗng', async () => {
      repo.count.mockResolvedValue(0);

      const entry = new Date('2026-09-20T08:00:00');
      const exit = new Date('2026-09-20T09:00:00');
      await expect(service.calculateFee(entry, exit)).resolves.toBe(5000); // rule demo id=1
    });
  });
});
