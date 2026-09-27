import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PricingController } from './feature/pricing/pricing.controller';
import { PricingService } from './feature/pricing/pricing.service';
import { PricingRuleEntity } from './data-access/pricing-rule.entity';

@Module({
  imports: [TypeOrmModule.forFeature([PricingRuleEntity])],
  controllers: [PricingController],
  providers: [PricingService],
  exports: [PricingService],
})
export class ConfigModule {}
