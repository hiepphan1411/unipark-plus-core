import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { ReputationComplaint } from './reputation-complaint.entity';
import { ComplaintSource, ComplaintStatus } from '../util/reputation.constants';

export type NewReputationComplaint = Pick<
  ReputationComplaint,
  'userId' | 'originEventId' | 'source' | 'reason' | 'attachmentUrl'
>;

@Injectable()
export class ReputationComplaintRepository {
  constructor(
    @InjectRepository(ReputationComplaint)
    private readonly repository: Repository<ReputationComplaint>,
  ) {}

  async create(
    data: NewReputationComplaint,
    manager: EntityManager = this.repository.manager,
  ): Promise<ReputationComplaint> {
    const values = { ...data, status: ComplaintStatus.PENDING };
    const result = await manager.insert(ReputationComplaint, values);
    return Object.assign(
      manager.create(ReputationComplaint, values),
      result.generatedMaps[0] as Partial<ReputationComplaint>,
    );
  }

  findByIdWithEvent(id: string): Promise<ReputationComplaint | null> {
    return this.repository.findOne({
      where: { id },
      relations: { originEvent: true, user: true },
    });
  }

  // Khóa dòng khiếu nại để 2 bảo vệ bấm cùng lúc không xử lý trùng
  lockById(
    manager: EntityManager,
    id: string,
  ): Promise<ReputationComplaint | null> {
    return manager
      .createQueryBuilder(ReputationComplaint, 'complaint')
      .setLock('pessimistic_write')
      .where('complaint.id = :id', { id })
      .getOne();
  }

  existsUserComplaintForEvent(originEventId: string): Promise<boolean> {
    return this.repository.exists({
      where: { originEventId, source: ComplaintSource.USER },
    });
  }

  existsAcceptedForEvent(
    manager: EntityManager,
    originEventId: string,
  ): Promise<boolean> {
    return manager.exists(ReputationComplaint, {
      where: { originEventId, status: ComplaintStatus.ACCEPTED },
    });
  }

  saveResolution(
    manager: EntityManager,
    complaint: ReputationComplaint,
  ): Promise<ReputationComplaint> {
    return manager.save(ReputationComplaint, complaint);
  }

  findPageByUser(
    userId: number,
    page: number,
    limit: number,
  ): Promise<[ReputationComplaint[], number]> {
    return this.repository.findAndCount({
      where: { userId, source: ComplaintSource.USER },
      relations: { originEvent: true },
      order: { submittedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  findPage(
    filter: { status?: ComplaintStatus; source?: ComplaintSource },
    page: number,
    limit: number,
  ): Promise<[ReputationComplaint[], number]> {
    return this.repository.findAndCount({
      where: {
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.source ? { source: filter.source } : {}),
      },
      relations: { originEvent: true, user: true },
      order: { submittedAt: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }
}
