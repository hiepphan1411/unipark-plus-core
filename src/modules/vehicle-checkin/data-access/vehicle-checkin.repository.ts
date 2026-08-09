import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Vehicle } from './vehicle.entity';
import { CheckinSession } from './checkin-session.entity';
import { CheckinStatus } from '../util/vehicle-checkin.constants';

@Injectable()
export class VehicleCheckinRepository {
  constructor(
    @InjectRepository(Vehicle)
    private readonly vehicleRepository: Repository<Vehicle>,
    @InjectRepository(CheckinSession)
    private readonly checkinSessionRepository: Repository<CheckinSession>,
  ) {}

  findVehicleByPlate(plateNumber: string): Promise<Vehicle | null> {
    return this.vehicleRepository.findOne({ where: { plateNumber } });
  }

  saveVehicle(vehicle: Vehicle): Promise<Vehicle> {
    return this.vehicleRepository.save(vehicle);
  }

  findActiveSessionByVehicleId(
    vehicleId: string,
  ): Promise<CheckinSession | null> {
    return this.checkinSessionRepository.findOne({
      where: { vehicleId, status: CheckinStatus.CHECKED_IN },
    });
  }

  saveSession(session: CheckinSession): Promise<CheckinSession> {
    return this.checkinSessionRepository.save(session);
  }
}
