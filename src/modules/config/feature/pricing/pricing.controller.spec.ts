import { Test, TestingModule } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { ROLES_KEY } from '../../../../common/decorators/roles.decorator';
import { UserRole } from '../../../auth/util/auth.constants';
import { PricingController } from './pricing.controller';
import { CreatePricingRuleDto } from './pricing-rule.dto';
import { PricingService } from './pricing.service';

describe('PricingController', () => {
  let controller: PricingController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PricingController],
      providers: [
        {
          provide: PricingService,
          useValue: {
            getPricingRules: jest.fn(),
            getActivePricingRule: jest.fn(),
            createPricingRule: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<PricingController>(PricingController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('chỉ admin được lên lịch và endpoint cũ trả 405', () => {
    expect(
      Reflect.getMetadata(
        ROLES_KEY,
        PricingController.prototype.createPricingRule,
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
