import { Module } from '@nestjs/common';
import { MqttModule } from '../../mqtt/mqtt.module';
import { NotificationModule } from '../notification/notification.module';
import { SystemModule } from '../system/system.module';
import { SystemHealthController } from './feature/system-health.controller';
import { SystemHealthCron } from './feature/system-health.cron';
import { SystemHealthService } from './feature/system-health.service';

/** Giám sát máy chủ từ bên trong: kiểm tra mỗi phút, báo admin khi đổi trạng thái. */
@Module({
  imports: [MqttModule, NotificationModule, SystemModule],
  controllers: [SystemHealthController],
  providers: [SystemHealthService, SystemHealthCron],
})
export class MonitoringModule {}
