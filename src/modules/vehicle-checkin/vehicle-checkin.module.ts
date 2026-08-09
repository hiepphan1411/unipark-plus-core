import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MqttModule } from '../../mqtt/mqtt.module';
import { VehicleCheckinController } from './feature/vehicle-checkin.controller';
import { VehicleCheckinService } from './feature/vehicle-checkin.service';
import { Vehicle } from './data-access/vehicle.entity';
import { CheckinSession } from './data-access/checkin-session.entity';
import { VehicleCheckinRepository } from './data-access/vehicle-checkin.repository';

@Module({
  imports: [TypeOrmModule.forFeature([Vehicle, CheckinSession]), MqttModule],
  controllers: [VehicleCheckinController],
  providers: [VehicleCheckinService, VehicleCheckinRepository],
  exports: [VehicleCheckinService],
})
export class VehicleCheckinModule {}
