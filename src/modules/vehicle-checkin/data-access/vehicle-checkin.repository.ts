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

  /** Xe của 1 chủ xe, xe mặc định lên đầu rồi tới xe khai báo gần nhất. */
  findVehiclesByUserId(userId: number): Promise<Vehicle[]> {
    return this.vehicleRepository.find({
      where: { userId, isDelete: false },
      order: { isDefault: 'DESC', createdAt: 'DESC' },
    });
  }

  findVehicleByIdForUser(id: number, userId: number): Promise<Vehicle | null> {
    return this.vehicleRepository.findOne({
      where: { id, userId, isDelete: false },
    });
  }

  /** Bỏ cờ mặc định ở mọi xe của chủ xe - gọi trước khi đặt xe mặc định mới. */
  async clearDefaultVehicles(userId: number): Promise<void> {
    await this.vehicleRepository.update({ userId }, { isDefault: false });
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
