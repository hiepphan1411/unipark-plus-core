import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { PackageRefundRequest } from './package-refund-request.entity';

@Injectable()
export class PackageRefundRequestRepository {
  constructor(
    @InjectRepository(PackageRefundRequest)
    private readonly repository: Repository<PackageRefundRequest>,
  ) {}

  findByUserId(userId: number): Promise<PackageRefundRequest[]> {
    return this.repository.find({
      where: { userId },
      relations: { userPackage: { servicePackage: true } },
      order: { requestedAt: 'DESC' },
    });
  }

  saveWithManager(
    manager: EntityManager,
    request: PackageRefundRequest,
  ): Promise<PackageRefundRequest> {
    return manager.save(PackageRefundRequest, request);
  }
}
