import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemController } from './feature/system/system.controller';
import { SystemService } from './feature/system/system.service';
import { SystemSettingsController } from './feature/settings/system-settings.controller';
import { SystemSettingsService } from './feature/settings/system-settings.service';
import { SystemLogEntity } from './data-access/system-log.entity';
import { SystemLogRepository } from './data-access/system-log.repository';
import { SystemSetting } from './data-access/system-setting.entity';
import { SystemSettingRepository } from './data-access/system-setting.repository';

@Module({
  imports: [TypeOrmModule.forFeature([SystemLogEntity, SystemSetting])],
  controllers: [SystemController, SystemSettingsController],
  providers: [
    SystemService,
    SystemLogRepository,
    SystemSettingsService,
    SystemSettingRepository,
  ],
  exports: [SystemService, SystemSettingsService],
})
export class SystemModule {}
