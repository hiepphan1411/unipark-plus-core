import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PricingRuleEntity } from '../../data-access/pricing-rule.entity';

const MS_PER_HOUR = 3_600_000;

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
          basePrice: 5000,
          maxHours: 4,
          overtimeFee: 2000,
          nightPrice: 7000,
          nightStartHour: 22,
          nightEndHour: 6,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: 2,
          vehicleType: 'car',
          basePrice: 20000,
          maxHours: 4,
          overtimeFee: 10000,
          nightPrice: 25000,
          nightStartHour: 22,
          nightEndHour: 6,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ];
    }
    return this.pricingRuleRepo.find();
  }

  async createPricingRule(data: Partial<PricingRuleEntity>): Promise<PricingRuleEntity> {
    const rule = this.pricingRuleRepo.create(data);
    return this.pricingRuleRepo.save(rule);
  }

  async updatePricingRule(id: number, data: Partial<PricingRuleEntity>): Promise<PricingRuleEntity> {
    const rule = await this.pricingRuleRepo.findOne({ where: { id } });
    if (!rule) {
      throw new NotFoundException('Pricing rule not found');
    }
    Object.assign(rule, data);
    return this.pricingRuleRepo.save(rule);
  }

  /**
   * Tính phí gửi xe theo công thức "giá cơ bản + phí quá giờ", dùng chung cho khách vãng lai
   * và khách đã đăng ký nhưng không có gói hiệu lực. Luôn lấy DÒNG ĐẦU TIÊN của bảng giá (AI
   * chưa phân loại được loại xe thật - đây là giới hạn tạm thời, không cố match vehicleType).
   * Phân loại ngày/đêm dựa trên GIỜ CHECKOUT (exitTime), không phải giờ checkin.
   */
  async calculateFee(entryTime: Date, exitTime: Date): Promise<number> {
    const rules = await this.getPricingRules();
    const rule = rules[0];
    if (!rule) {
      return 0;
    }

    const hoursParked = Math.max(
      1,
      Math.ceil((exitTime.getTime() - entryTime.getTime()) / MS_PER_HOUR),
    );

    const rate = this.isNightRate(exitTime, rule)
      ? Number(rule.nightPrice)
      : Number(rule.basePrice);
    const overtimeFee = Number(rule.overtimeFee);
    const maxHours = rule.maxHours;

    return hoursParked <= maxHours
      ? rate
      : rate + (hoursParked - maxHours) * overtimeFee;
  }

  /** Hỗ trợ khung giờ đêm vắt qua nửa đêm (vd nightStartHour=22, nightEndHour=6). */
  private isNightRate(exitTime: Date, rule: PricingRuleEntity): boolean {
    const hour = exitTime.getHours();
    const start = rule.nightStartHour;
    const end = rule.nightEndHour;
    if (start === end) return false;
    return start < end ? hour >= start && hour < end : hour >= start || hour < end;
  }
}
