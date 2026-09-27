import { Module } from '@nestjs/common';
import { DashboardController } from './feature/dashboard.controller';
import { DashboardService } from './feature/dashboard.service';
import { DashboardRepository } from './data-access/dashboard.repository';
import { SystemModule } from '../system/system.module';

@Module({
  imports: [SystemModule],
  controllers: [DashboardController],
  providers: [DashboardService, DashboardRepository],
})
export class DashboardModule {}
