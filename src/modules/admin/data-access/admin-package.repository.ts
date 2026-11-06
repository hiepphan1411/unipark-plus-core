import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ServicePackage } from '../../payment/data-access/service-package.entity';

export type PackageRemovalResult =
  | { status: 'not_found' }
  | { status: 'in_use' }
  | { status: 'deleted'; servicePackage: ServicePackage };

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

  remove(id: number): Promise<PackageRemovalResult> {
    return this.dataSource.transaction(async (manager) => {
      const packages = manager.getRepository(ServicePackage);
      // FK inserts also lock the parent: the check and deletion must share this lock.
      const servicePackage = await packages.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!servicePackage) return { status: 'not_found' };

      const [references] = await manager.query<{ inUse: boolean }[]>(
        `SELECT EXISTS(SELECT 1 FROM user_packages WHERE package_id = $1)
             OR EXISTS(SELECT 1 FROM parking_sessions WHERE package_id = $1) AS "inUse"`,
        [id],
      );
      if (references.inUse) return { status: 'in_use' };

      await packages.delete(id);
      return { status: 'deleted', servicePackage };
    });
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

  async purchaseCounts(): Promise<Map<number, number>> {
    // Every purchase is history, including expired, cancelled and refunded records.
    const rows = await this.dataSource.query<
      { packageId: number; count: number }[]
    >(
      `SELECT package_id AS "packageId", COUNT(*)::int AS "count"
         FROM user_packages GROUP BY package_id`,
    );
    return new Map(rows.map((row) => [row.packageId, row.count]));
  }
}
