import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SystemLogEntity } from './system-log.entity';
import { User } from '../../auth/data-access/user.entity';

export interface SystemLogWithUser {
  log: SystemLogEntity;
  userName: string | null;
  userEmail: string | null;
}

@Injectable()
export class SystemLogRepository {
  constructor(
    @InjectRepository(SystemLogEntity)
    private readonly repository: Repository<SystemLogEntity>,
  ) {}

  findAll(): Promise<SystemLogEntity[]> {
    return this.repository.find({ order: { timestamp: 'DESC' } });
  }

  async findByContext(
    context: string,
    limit: number,
  ): Promise<SystemLogWithUser[]> {
    const { entities, raw } = await this.repository
      .createQueryBuilder('log')
      .leftJoin(User, 'user', 'user.id = log.userId')
      .addSelect('user.fullName', 'userName')
      .addSelect('user.email', 'userEmail')
      .where('log.context = :context', { context })
      .orderBy('log.timestamp', 'DESC')
      .limit(limit)
      .getRawAndEntities<{
        userName: string | null;
        userEmail: string | null;
      }>();
    return entities.map((log, index) => ({
      log,
      userName: raw[index]?.userName ?? null,
      userEmail: raw[index]?.userEmail ?? null,
    }));
  }

  save(log: SystemLogEntity): Promise<SystemLogEntity> {
    return this.repository.save(log);
  }
}
