import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Vehicle } from './vehicle.entity';
import { ParkingSession } from './parking-session.entity';
import { CheckinStatus } from '../util/vehicle-checkin.constants';

@Injectable()
export class VehicleCheckinRepository {
  constructor(
    @InjectRepository(Vehicle)
    private readonly vehicleRepository: Repository<Vehicle>,
    @InjectRepository(ParkingSession)
    private readonly parkingSessionRepository: Repository<ParkingSession>,
  ) {}

  findVehicleByPlate(plate: string): Promise<Vehicle | null> {
    return this.vehicleRepository.findOne({ where: { plate } });
  }

  saveVehicle(vehicle: Vehicle): Promise<Vehicle> {
    return this.vehicleRepository.save(vehicle);
  }

  findActiveSessionByVehicleId(
    vehicleId: number,
  ): Promise<ParkingSession | null> {
    return this.parkingSessionRepository.findOne({
      where: { vehicleId, status: CheckinStatus.CHECKED_IN },
    });
  }

  saveSession(session: ParkingSession): Promise<ParkingSession> {
    return this.parkingSessionRepository.save(session);
  }
}
