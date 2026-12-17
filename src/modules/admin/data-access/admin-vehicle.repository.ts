import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, Not, Repository } from 'typeorm';
import { Vehicle } from '../../vehicle-checkin/data-access/vehicle.entity';
import { VehicleType } from '../../vehicle-checkin/util/vehicle-checkin.constants';

@Injectable()
export class AdminVehicleRepository {
  constructor(
    @InjectRepository(Vehicle) private readonly repository: Repository<Vehicle>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  findPage(
    filter: { q?: string; vehicleType?: VehicleType },
    page: number,
    limit: number,
  ): Promise<[Vehicle[], number]> {
    const qb = this.repository
      .createQueryBuilder('vehicle')
      .leftJoinAndSelect('vehicle.user', 'user')
      .where('vehicle.isDelete = false');
    const keyword = filter.q?.trim();
    if (keyword) {
      // Biển số lưu dạng đã bỏ ký tự đặc biệt - so cả chuỗi gốc lẫn chuỗi đã chuẩn hóa
      const plateKeyword = keyword.toUpperCase().replace(/[^A-Z0-9]/g, '');
      qb.andWhere(
        new Brackets((w) => {
          w.where('user.fullName ILIKE :kw', { kw: `%${keyword}%` }).orWhere(
            'user.email ILIKE :kw',
          );
          if (plateKeyword)
            w.orWhere('vehicle.plate ILIKE :plate', {
              plate: `%${plateKeyword}%`,
            });
        }),
      );
    }
    if (filter.vehicleType)
      qb.andWhere('vehicle.vehicleType = :type', { type: filter.vehicleType });
    return qb
      .orderBy('vehicle.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
  }

  findById(id: number): Promise<Vehicle | null> {
    return this.repository.findOne({
      where: { id, isDelete: false },
      relations: { user: true },
    });
  }

  plateTaken(plate: string, exceptId: number): Promise<boolean> {
    return this.repository.exists({ where: { plate, id: Not(exceptId) } });
  }

  save(vehicle: Vehicle): Promise<Vehicle> {
    return this.repository.save(vehicle);
  }

  countActiveByUser(userId: number): Promise<number> {
    return this.repository.count({ where: { userId, isDelete: false } });
  }

  /** Chủ cũ còn xe khác mà không xe nào mặc định thì nâng xe mới nhất lên - giống lúc tự gỡ xe. */
  async ensureDefaultVehicle(userId: number): Promise<void> {
    const vehicles = await this.repository.find({
      where: { userId, isDelete: false },
      order: { createdAt: 'DESC' },
    });
    if (vehicles.length === 0 || vehicles.some((item) => item.isDefault)) {
      return;
    }
    vehicles[0].isDefault = true;
    await this.repository.save(vehicles[0]);
  }

  async idsInLot(vehicleIds: number[]): Promise<Set<number>> {
    if (vehicleIds.length === 0) return new Set();
    const rows = await this.dataSource.query<{ vehicleId: number }[]>(
      `SELECT DISTINCT vehicle_id AS "vehicleId" FROM parking_sessions
        WHERE status = 'checked_in' AND vehicle_id = ANY($1::int[])`,
      [vehicleIds],
    );
    return new Set(rows.map((row) => row.vehicleId));
  }
}
