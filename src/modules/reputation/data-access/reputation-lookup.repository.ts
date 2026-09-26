import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { User } from '../../auth/data-access/user.entity';
import { Vehicle } from '../../vehicle-checkin/data-access/vehicle.entity';
import { CameraConfig } from '../../vehicle-checkin/data-access/camera-config.entity';

// Truy vấn bảng của module khác mà ReputationModule cần - gom 1 chỗ để service không chạm TypeORM
@Injectable()
export class ReputationLookupRepository {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Vehicle)
    private readonly vehicleRepository: Repository<Vehicle>,
    @InjectRepository(CameraConfig)
    private readonly cameraRepository: Repository<CameraConfig>,
  ) {}

  // SELECT ... FOR UPDATE: nhiều camera báo vi phạm cùng lúc sẽ xếp hàng tại đây
  lockUser(manager: EntityManager, userId: number): Promise<User | null> {
    return manager
      .createQueryBuilder(User, 'user')
      .setLock('pessimistic_write')
      .where('user.id = :userId', { userId })
      .getOne();
  }

  // Chỉ ReputationService được gọi hàm này
  async setReputationPoint(
    manager: EntityManager,
    userId: number,
    points: number,
  ): Promise<void> {
    await manager.update(User, { id: userId }, { reputationPoint: points });
  }

  findUserById(userId: number): Promise<User | null> {
    return this.userRepository.findOne({ where: { id: userId } });
  }

  async findVehicleOwnerId(vehicleId: number): Promise<number | null> {
    const vehicle = await this.vehicleRepository.findOne({
      where: { id: vehicleId, isDelete: false },
    });
    return vehicle?.userId ?? null;
  }

  cameraExists(cameraId: string): Promise<boolean> {
    return this.cameraRepository.exists({ where: { id: cameraId } });
  }
}
