import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemController } from './feature/system/system.controller';
import { SystemService } from './feature/system/system.service';
import { SystemLogEntity } from './data-access/system-log.entity';
import { SystemLogRepository } from './data-access/system-log.repository';

@Module({
  imports: [TypeOrmModule.forFeature([SystemLogEntity])],
  controllers: [SystemController],
  providers: [SystemService, SystemLogRepository],
  exports: [SystemService],
})
export class SystemModule {}
