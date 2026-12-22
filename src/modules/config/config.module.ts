import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PricingController } from './feature/pricing/pricing.controller';
import { PricingService } from './feature/pricing/pricing.service';
import { PricingRuleEntity } from './data-access/pricing-rule.entity';
import { SystemModule } from '../system/system.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([PricingRuleEntity]),
    forwardRef(() => SystemModule),
  ],
  controllers: [PricingController],
  providers: [PricingService],
  exports: [PricingService],
})
export class ConfigModule {}
