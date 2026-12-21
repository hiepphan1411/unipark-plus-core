import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isUniqueViolation } from '../../../../common/utils/db-error.util';
import {
  PRICING_VEHICLE_TYPE_UNIQUE_INDEX,
  PricingRuleEntity,
} from '../../data-access/pricing-rule.entity';

// Mốc "qua đêm" tính theo lịch Việt Nam - server có thể chạy UTC
const PARKING_TIME_ZONE = 'Asia/Ho_Chi_Minh';

/** Phí 1 lượt gửi xe, tách rõ từng khoản để hiển thị/ghi nhận riêng khoản phạt. */
export interface ParkingCharge {
  baseFee: number;
  /** 0 khi không qua đêm. */
  overnightPenalty: number;
  isOvernight: boolean;
  total: number;
  /** Dòng giá đã dùng để tính, null khi bảng giá trống (đang dùng giá mặc định). */
  pricingRuleId?: number | null;
}

/** Xe còn trong bãi lúc 0h = giờ vào và giờ ra rơi vào 2 ngày khác nhau (giờ VN). */
export function isOvernightStay(entryTime: Date, exitTime: Date): boolean {
  const day = (date: Date) =>
    new Date(date).toLocaleDateString('en-CA', { timeZone: PARKING_TIME_ZONE });
  return exitTime > entryTime && day(entryTime) !== day(exitTime);
}

@Injectable()
export class PricingService {
  constructor(
    @InjectRepository(PricingRuleEntity)
    private readonly pricingRuleRepo: Repository<PricingRuleEntity>,
  ) {}

  async getPricingRules(): Promise<PricingRuleEntity[]> {
    // Nếu bảng rỗng, trả về demo data (để demo Frontend không bị gãy)
    const count = await this.pricingRuleRepo.count();
    if (count === 0) {
      return [
        {
          id: 1,
          vehicleType: 'motorcycle',
          basePrice: '3000.00',
          overnightPenalty: '15000.00',
          maxHours: 4,
          overtimeFee: '2000.00',
          nightPrice: '7000.00',
          nightStartHour: 22,
          nightEndHour: 6,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: 2,
          vehicleType: 'car',
          basePrice: '20000.00',
          overnightPenalty: '15000.00',
          maxHours: 4,
          overtimeFee: '10000.00',
          nightPrice: '25000.00',
          nightStartHour: 22,
          nightEndHour: 6,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];
    }
    return this.pricingRuleRepo.find();
  }

  async createPricingRule(
    data: Partial<PricingRuleEntity>,
  ): Promise<PricingRuleEntity> {
    return this.saveRule(this.pricingRuleRepo.create(data));
  }

  async updatePricingRule(
    id: number,
    data: Partial<PricingRuleEntity>,
  ): Promise<PricingRuleEntity> {
    const rule = await this.pricingRuleRepo.findOne({ where: { id } });
    if (!rule) {
      throw new NotFoundException('Pricing rule not found');
    }
    Object.assign(rule, data);
    return this.saveRule(rule);
  }

  private async saveRule(rule: PricingRuleEntity): Promise<PricingRuleEntity> {
    try {
      return await this.pricingRuleRepo.save(rule);
    } catch (error) {
      if (isUniqueViolation(error, PRICING_VEHICLE_TYPE_UNIQUE_INDEX)) {
        throw new ConflictException(
          'Loại xe này đã có dòng giá, hãy sửa dòng hiện có',
        );
      }
      throw error;
    }
  }

  async getPrimaryRule(): Promise<PricingRuleEntity | null> {
    const [rule] = await this.pricingRuleRepo.find({
      order: { id: 'ASC' },
      take: 1,
    });
    return rule ?? null;
  }

  async updatePrimaryRule(data: {
    basePrice?: number;
    overnightPenalty?: number;
  }): Promise<PricingRuleEntity> {
    const rule =
      (await this.getPrimaryRule()) ??
      this.pricingRuleRepo.create({ vehicleType: 'motorcycle' });
    if (data.basePrice !== undefined) {
      rule.basePrice = data.basePrice.toFixed(2);
    }
    if (data.overnightPenalty !== undefined) {
      rule.overnightPenalty = data.overnightPenalty.toFixed(2);
    }
    return this.pricingRuleRepo.save(rule);
  }

  /**
   * Phí 1 lượt = phí phẳng basePrice; xe còn trong bãi lúc 0h thì cộng thêm overnightPenalty.
   * Luôn lấy DÒNG ĐẦU TIÊN của bảng giá (AI chưa phân loại được loại xe thật - giới hạn tạm
   * thời, không cố match vehicleType).
   */
  async calculateCharge(
    entryTime: Date,
    exitTime: Date,
  ): Promise<ParkingCharge> {
    // Dùng đúng dòng mà màn cấu hình sửa (updatePrimaryRule), bảng trống thì lấy giá mặc định
    const stored = await this.getPrimaryRule();
    const rule = stored ?? (await this.getPricingRules())[0];
    if (!rule) {
      return {
        baseFee: 0,
        overnightPenalty: 0,
        isOvernight: false,
        total: 0,
        pricingRuleId: null,
      };
    }

    const baseFee = Number(rule.basePrice);
    const isOvernight = isOvernightStay(entryTime, exitTime);
    const overnightPenalty = isOvernight
      ? Number(rule.overnightPenalty ?? 0)
      : 0;
    return {
      baseFee,
      overnightPenalty,
      isOvernight,
      total: baseFee + overnightPenalty,
      pricingRuleId: stored?.id ?? null,
    };
  }

  /** Tổng phí 1 lượt - giữ cho các chỗ chỉ cần con số cuối. */
  async calculateFee(entryTime: Date, exitTime: Date): Promise<number> {
    return (await this.calculateCharge(entryTime, exitTime)).total;
  }
}
