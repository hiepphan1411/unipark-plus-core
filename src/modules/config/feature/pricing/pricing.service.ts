import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PricingRuleEntity } from '../../data-access/pricing-rule.entity';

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
        { id: 1, vehicleType: 'motorcycle', basePrice: 5000, maxHours: 4, overtimeFee: 2000, createdAt: new Date(), updatedAt: new Date() },
        { id: 2, vehicleType: 'car', basePrice: 20000, maxHours: 4, overtimeFee: 10000, createdAt: new Date(), updatedAt: new Date() },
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
}
