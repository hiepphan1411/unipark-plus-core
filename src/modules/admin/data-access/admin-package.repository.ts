import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ServicePackage } from '../../payment/data-access/service-package.entity';

@Injectable()
export class AdminPackageRepository {
  constructor(
    @InjectRepository(ServicePackage)
    private readonly repository: Repository<ServicePackage>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  findAll(): Promise<ServicePackage[]> {
    return this.repository.find({ order: { isActive: 'DESC', price: 'ASC' } });
  }

  findById(id: number): Promise<ServicePackage | null> {
    return this.repository.findOne({ where: { id } });
  }

  save(servicePackage: ServicePackage): Promise<ServicePackage> {
    return this.repository.save(servicePackage);
  }

  async remove(servicePackage: ServicePackage): Promise<void> {
    await this.repository.remove(servicePackage);
  }

  async usageCounts(): Promise<Map<number, number>> {
    const rows = await this.dataSource.query<
      { packageId: number; count: number }[]
    >(
      `SELECT package_id AS "packageId", COUNT(*)::int AS "count"
         FROM parking_sessions WHERE package_id IS NOT NULL GROUP BY package_id`,
    );
    return new Map(rows.map((row) => [row.packageId, row.count]));
  }
}
