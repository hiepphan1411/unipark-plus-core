import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PricingController } from './feature/pricing/pricing.controller';
import { PricingNoticeService } from './feature/pricing/pricing-notice.service';
import { PricingService } from './feature/pricing/pricing.service';
import { PricingRuleEntity } from './data-access/pricing-rule.entity';
import { NotificationModule } from '../notification/notification.module';
import { SystemModule } from '../system/system.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([PricingRuleEntity]),
    NotificationModule,
    forwardRef(() => SystemModule),
  ],
  controllers: [PricingController],
  providers: [PricingService, PricingNoticeService],
  exports: [PricingService],
})
export class ConfigModule {}
