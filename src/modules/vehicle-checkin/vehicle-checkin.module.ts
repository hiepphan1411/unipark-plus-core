import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { MqttModule } from '../../mqtt/mqtt.module';
import { VehicleCheckinController } from './feature/vehicle-checkin.controller';
import { VehicleCheckinService } from './feature/vehicle-checkin.service';
import { AiRecognitionService } from './feature/ai-recognition.service';
import { Vehicle } from './data-access/vehicle.entity';
import { CheckinSession } from './data-access/checkin-session.entity';
import { CameraConfig } from './data-access/camera-config.entity';
import { VehicleCheckinRepository } from './data-access/vehicle-checkin.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([Vehicle, CheckinSession, CameraConfig]),
    MqttModule,
    HttpModule.register({ timeout: 15000 }),
  ],
  controllers: [VehicleCheckinController],
  providers: [
    VehicleCheckinService,
    VehicleCheckinRepository,
    AiRecognitionService,
  ],
  exports: [VehicleCheckinService],
})
export class VehicleCheckinModule {}
