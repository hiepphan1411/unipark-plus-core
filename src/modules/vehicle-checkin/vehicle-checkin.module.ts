import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { JwtModule } from '@nestjs/jwt';
import { MqttModule } from '../../mqtt/mqtt.module';
import { AuthModule } from '../auth/auth.module';
import { VehicleCheckinController } from './feature/vehicle-checkin.controller';
import { VehicleCheckinService } from './feature/vehicle-checkin.service';
import { AiRecognitionService } from './feature/ai-recognition.service';
import { CameraCaptureService } from './feature/camera-capture.service';
import { GateEventListenerService } from './feature/gate-event-listener.service';
import { GateMonitorGateway } from './feature/gate-monitor.gateway';
import { VehicleCheckinSeederService } from './feature/vehicle-checkin-seeder.service';
import { Vehicle } from './data-access/vehicle.entity';
import { CheckinSession } from './data-access/checkin-session.entity';
import { CameraConfig } from './data-access/camera-config.entity';
import { RfidCard } from './data-access/rfid-card.entity';
import { VehicleCheckinRepository } from './data-access/vehicle-checkin.repository';
import { RfidRecognitionAttemptRepository } from './data-access/rfid-recognition-attempt.repository';
import { User } from '../auth/data-access/user.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Vehicle,
      CheckinSession,
      CameraConfig,
      RfidCard,
      User,
    ]),
    MqttModule,
    HttpModule.register({ timeout: 15000 }),
    AuthModule,
    // register({}) - không cấu hình secret mặc định, GateMonitorGateway tự truyền secret khi
    // verify (giống cách WalletGateway dùng ở module payment), tránh phải export JwtModule
    // từ AuthModule.
    JwtModule.register({}),
  ],
  controllers: [VehicleCheckinController],
  providers: [
    VehicleCheckinService,
    VehicleCheckinRepository,
    RfidRecognitionAttemptRepository,
    AiRecognitionService,
    CameraCaptureService,
    GateEventListenerService,
    GateMonitorGateway,
    VehicleCheckinSeederService,
  ],
  exports: [VehicleCheckinService, GateMonitorGateway],
})
export class VehicleCheckinModule {}
