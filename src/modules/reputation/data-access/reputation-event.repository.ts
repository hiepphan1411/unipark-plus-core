import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { ReputationEvent } from './reputation-event.entity';
import { ReputationEventType } from '../util/reputation.constants';

export interface ReputationEventFilter {
  userId?: number;
  eventType?: ReputationEventType;
  from?: Date;
  to?: Date;
}

export type NewReputationEvent = Pick<
  ReputationEvent,
  | 'userId'
  | 'eventType'
  | 'impactPoints'
  | 'pointsBefore'
  | 'pointsAfter'
  | 'cameraId'
  | 'evidenceUrl'
  | 'handledBy'
  | 'note'
  | 'complaintId'
>;

// APPEND-ONLY: chủ đích không có update()/delete()/softDelete()
@Injectable()
export class ReputationEventRepository {
  constructor(
    @InjectRepository(ReputationEvent)
    private readonly repository: Repository<ReputationEvent>,
  ) {}

  // Dùng insert thay vì save để không bao giờ rơi vào nhánh UPDATE của save()
  async create(
    manager: EntityManager,
    data: NewReputationEvent,
  ): Promise<ReputationEvent> {
    const result = await manager.insert(ReputationEvent, { ...data });
    return Object.assign(
      manager.create(ReputationEvent, data),
      result.generatedMaps[0] as Partial<ReputationEvent>,
    );
  }

  findById(id: string): Promise<ReputationEvent | null> {
    return this.repository.findOne({ where: { id } });
  }

  findPage(
    filter: ReputationEventFilter,
    page: number,
    limit: number,
  ): Promise<[ReputationEvent[], number]> {
    const qb = this.repository
      .createQueryBuilder('event')
      .orderBy('event.occurredAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (filter.userId !== undefined) {
      qb.andWhere('event.userId = :userId', { userId: filter.userId });
    }
    if (filter.eventType) {
      qb.andWhere('event.eventType = :eventType', {
        eventType: filter.eventType,
      });
    }
    if (filter.from) {
      qb.andWhere('event.occurredAt >= :from', { from: filter.from });
    }
    if (filter.to) {
      qb.andWhere('event.occurredAt <= :to', { to: filter.to });
    }
    return qb.getManyAndCount();
  }

  async countByTypeSince(
    userId: number,
    since: Date,
    eventTypes: readonly ReputationEventType[],
  ): Promise<Partial<Record<ReputationEventType, number>>> {
    const rows = await this.repository
      .createQueryBuilder('event')
      .select('event.eventType', 'eventType')
      .addSelect('COUNT(*)', 'count')
      .where('event.userId = :userId', { userId })
      .andWhere('event.occurredAt >= :since', { since })
      .andWhere('event.eventType IN (:...eventTypes)', { eventTypes })
      .groupBy('event.eventType')
      .getRawMany<{ eventType: ReputationEventType; count: string }>();

    return Object.fromEntries(
      rows.map((row) => [row.eventType, Number(row.count)]),
    );
  }
}
