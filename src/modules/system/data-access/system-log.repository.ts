import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SystemLogEntity } from './system-log.entity';

@Injectable()
export class SystemLogRepository {
  constructor(
    @InjectRepository(SystemLogEntity)
    private readonly repository: Repository<SystemLogEntity>,
  ) {}

  findAll(): Promise<SystemLogEntity[]> {
    return this.repository.find({ order: { timestamp: 'DESC' } });
  }

  save(log: SystemLogEntity): Promise<SystemLogEntity> {
    return this.repository.save(log);
  }
}
