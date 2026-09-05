import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ServicePackage } from './service-package.entity';

@Injectable()
export class ServicePackageRepository {
  constructor(
    @InjectRepository(ServicePackage)
    private readonly repository: Repository<ServicePackage>,
  ) {}

  findActiveById(id: number): Promise<ServicePackage | null> {
    return this.repository.findOne({ where: { id, isActive: true } });
  }

  findAllActive(): Promise<ServicePackage[]> {
    return this.repository.find({ where: { isActive: true } });
  }
}
