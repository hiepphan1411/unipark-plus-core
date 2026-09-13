import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { MqttModule } from '../../mqtt/mqtt.module';
import { VehicleCheckinController } from './feature/vehicle-checkin.controller';
import { VehicleCheckinService } from './feature/vehicle-checkin.service';
import { AiRecognitionService } from './feature/ai-recognition.service';
import { CameraCaptureService } from './feature/camera-capture.service';
import { GateEventListenerService } from './feature/gate-event-listener.service';
import { VehicleCheckinSeederService } from './feature/vehicle-checkin-seeder.service';
import { Vehicle } from './data-access/vehicle.entity';
import { CheckinSession } from './data-access/checkin-session.entity';
import { CameraConfig } from './data-access/camera-config.entity';
import { RfidCard } from './data-access/rfid-card.entity';
import { VehicleCheckinRepository } from './data-access/vehicle-checkin.repository';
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
  ],
  controllers: [VehicleCheckinController],
  providers: [
    VehicleCheckinService,
    VehicleCheckinRepository,
    AiRecognitionService,
    CameraCaptureService,
    GateEventListenerService,
    VehicleCheckinSeederService,
  ],
  exports: [VehicleCheckinService],
})
export class VehicleCheckinModule {}
