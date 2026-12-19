import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MqttModule } from '../../mqtt/mqtt.module';
import { NotificationModule } from '../notification/notification.module';
import { ReputationModule } from '../reputation/reputation.module';
import { SystemModule } from '../system/system.module';
import { CameraConfig } from '../vehicle-checkin/data-access/camera-config.entity';
import { MonitorStateRepository } from './data-access/monitor-state.repository';
import { MonitorZone } from './data-access/monitor-zone.entity';
import { ParkingArea } from './data-access/parking-area.entity';
import { ParkingConfigRepository } from './data-access/parking-config.repository';
import { ParkingViolation } from './data-access/parking-violation.entity';
import { ParkingViolationRepository } from './data-access/parking-violation.repository';
import { OwnerIdentifierService } from './feature/owner-identifier.service';
import { ParkingConfigController } from './feature/parking-config.controller';
import { ParkingConfigService } from './feature/parking-config.service';
import { ParkingMonitorController } from './feature/parking-monitor.controller';
import { ParkingMonitorGateway } from './feature/parking-monitor.gateway';
import { ParkingMonitorScheduler } from './feature/parking-monitor.scheduler';
import { ParkingViolationService } from './feature/parking-violation.service';
import {
  ParkingAiClient,
  SurveillanceCameraClient,
} from './feature/surveillance-clients.service';
import { ViolationLifecycleService } from './feature/violation-lifecycle.service';
import { ZoneMonitorService } from './feature/zone-monitor.service';

// Giám sát trật tự đậu xe bằng ESP32-CAM: xem plant.md ở gốc repo
@Module({
  imports: [
    // CameraConfig chỉ để kiểm tra camera gắn vào vùng - không import VehicleCheckinModule để tránh vòng
    TypeOrmModule.forFeature([
      ParkingArea,
      MonitorZone,
      ParkingViolation,
      CameraConfig,
    ]),
    HttpModule.register({ timeout: 30000 }),
    JwtModule.register({}),
    MqttModule,
    NotificationModule,
    ReputationModule,
    SystemModule,
  ],
  controllers: [ParkingConfigController, ParkingMonitorController],
  providers: [
    ParkingConfigRepository,
    ParkingViolationRepository,
    MonitorStateRepository,
    SurveillanceCameraClient,
    ParkingAiClient,
    OwnerIdentifierService,
    ViolationLifecycleService,
    ZoneMonitorService,
    ParkingMonitorScheduler,
    ParkingConfigService,
    ParkingViolationService,
    ParkingMonitorGateway,
  ],
})
export class ParkingMonitorModule {}
