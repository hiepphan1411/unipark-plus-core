import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { ReputationEvent } from './reputation-event.entity';
import { ReputationEventType } from '../util/reputation.constants';
import {
  ChainVerification,
  ChainedRow,
  GENESIS_HASH,
  computeEventHash,
  verifyChainRows,
} from '../util/reputation-hash-chain.util';

export const LEDGER_CHAIN_LOCK_KEY = 7201526001;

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

  async create(
    manager: EntityManager,
    data: NewReputationEvent,
  ): Promise<ReputationEvent> {
    await manager.query('SELECT pg_advisory_xact_lock($1)', [
      LEDGER_CHAIN_LOCK_KEY,
    ]);
    const head = await this.findChainHead(manager);
    const chainSeq = head ? Number(head.chainSeq) + 1 : 1;
    const prevHash = head?.rowHash ?? GENESIS_HASH;
    const occurredAt = new Date();
    const rowHash = computeEventHash({
      ...data,
      chainSeq,
      prevHash,
      occurredAt,
    });
    const row = {
      ...data,
      occurredAt,
      chainSeq: String(chainSeq),
      prevHash,
      rowHash,
    };
    const result = await manager.insert(ReputationEvent, row);
    return Object.assign(
      manager.create(ReputationEvent, row),
      result.generatedMaps[0] as Partial<ReputationEvent>,
    );
  }

  private findChainHead(
    manager: EntityManager,
  ): Promise<Pick<ReputationEvent, 'chainSeq' | 'rowHash'> | null> {
    return manager
      .createQueryBuilder(ReputationEvent, 'event')
      .select(['event.chainSeq', 'event.rowHash'])
      .where('event.chainSeq IS NOT NULL')
      .orderBy('event.chainSeq', 'DESC')
      .limit(1)
      .getOne();
  }

  async verifyChain(): Promise<ChainVerification & { unchainedCount: number }> {
    const unchainedCount = await this.repository
      .createQueryBuilder('event')
      .where('event.chainSeq IS NULL')
      .getCount();
    const rows = await this.repository
      .createQueryBuilder('event')
      .where('event.chainSeq IS NOT NULL')
      .orderBy('event.chainSeq', 'ASC')
      .getMany();
    const result = verifyChainRows(
      rows.map((row): ChainedRow => ({
        id: row.id,
        chainSeq: Number(row.chainSeq),
        prevHash: row.prevHash ?? '',
        rowHash: row.rowHash ?? '',
        userId: row.userId,
        cameraId: row.cameraId,
        eventType: row.eventType,
        impactPoints: row.impactPoints,
        pointsBefore: row.pointsBefore,
        pointsAfter: row.pointsAfter,
        evidenceUrl: row.evidenceUrl,
        occurredAt: row.occurredAt,
        handledBy: row.handledBy,
        note: row.note,
        complaintId: row.complaintId,
      })),
    );
    return { ...result, unchainedCount };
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
