import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemController } from './feature/system/system.controller';
import { SystemService } from './feature/system/system.service';
import { SystemSettingsController } from './feature/settings/system-settings.controller';
import { SystemSettingsService } from './feature/settings/system-settings.service';
import { SystemParametersController } from './feature/parameters/system-parameters.controller';
import { SystemParametersService } from './feature/parameters/system-parameters.service';
import { SystemLogEntity } from './data-access/system-log.entity';
import { SystemLogRepository } from './data-access/system-log.repository';
import { SystemParameterEntity } from './data-access/system-parameter.entity';
import { SystemParameterRepository } from './data-access/system-parameter.repository';
import { SystemSetting } from './data-access/system-setting.entity';
import { SystemSettingRepository } from './data-access/system-setting.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SystemLogEntity,
      SystemSetting,
      SystemParameterEntity,
    ]),
  ],
  controllers: [
    SystemController,
    SystemSettingsController,
    SystemParametersController,
  ],
  providers: [
    SystemService,
    SystemLogRepository,
    SystemSettingsService,
    SystemSettingRepository,
    SystemParametersService,
    SystemParameterRepository,
  ],
  exports: [SystemService, SystemSettingsService, SystemParametersService],
})
export class SystemModule {}
