import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, MoreThan, Repository } from 'typeorm';
import { RfidCardBatch } from './rfid-card-batch.entity';
import { RfidCardRequest } from './rfid-card-request.entity';
import {
  RELEASED_REQUEST_STATUSES,
  RfidCardRequestStatus,
} from '../util/rfid-card.constants';

export type BatchStatusCounts = Record<RfidCardRequestStatus, number>;

@Injectable()
export class RfidCardBatchRepository {
  constructor(
    @InjectRepository(RfidCardBatch)
    private readonly batches: Repository<RfidCardBatch>,
    @InjectRepository(RfidCardRequest)
    private readonly requests: Repository<RfidCardRequest>,
  ) {}

  findById(id: string): Promise<RfidCardBatch | null> {
    return this.batches.findOne({ where: { id } });
  }

  // Khoá dòng đợt trong lúc đếm suất + ghi yêu cầu - 2 người đăng ký suất cuối không cùng lọt
  lockById(manager: EntityManager, id: string): Promise<RfidCardBatch | null> {
    return manager
      .createQueryBuilder(RfidCardBatch, 'batch')
      .setLock('pessimistic_write')
      .where('batch.id = :id', { id })
      .getOne();
  }

  save(batch: RfidCardBatch): Promise<RfidCardBatch> {
    return this.batches.save(batch);
  }

  async delete(id: string): Promise<void> {
    await this.batches.delete(id);
  }

  findPage(page: number, limit: number): Promise<[RfidCardBatch[], number]> {
    return this.batches.findAndCount({
      order: { registrationStartAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  /** Đợt app được thấy: chưa đóng và chưa hết hạn (gồm cả đợt sắp mở) */
  findVisibleForMembers(now: Date): Promise<RfidCardBatch[]> {
    return this.batches.find({
      where: { closedAt: IsNull(), registrationEndAt: MoreThan(now) },
      order: { registrationStartAt: 'ASC' },
    });
  }

  hasRequests(batchId: string): Promise<boolean> {
    return this.requests.exists({ where: { batchId } });
  }

  /** Số yêu cầu đang giữ suất (không tính đã huỷ/từ chối) */
  countTaken(manager: EntityManager, batchId: string): Promise<number> {
    return manager
      .createQueryBuilder(RfidCardRequest, 'req')
      .where('req.batchId = :batchId', { batchId })
      .andWhere('req.status NOT IN (:...released)', {
        released: RELEASED_REQUEST_STATUSES,
      })
      .getCount();
  }

  /** Đếm yêu cầu theo trạng thái cho nhiều đợt một lượt - tránh N+1 ở màn danh sách */
  async countByStatus(
    batchIds: string[],
  ): Promise<Map<string, BatchStatusCounts>> {
    const result = new Map<string, BatchStatusCounts>();
    if (batchIds.length === 0) return result;
    const rows = await this.requests
      .createQueryBuilder('req')
      .select('req.batchId', 'batchId')
      .addSelect('req.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('req.batchId IN (:...batchIds)', { batchIds })
      .groupBy('req.batchId')
      .addGroupBy('req.status')
      .getRawMany<{
        batchId: string;
        status: RfidCardRequestStatus;
        count: string;
      }>();
    for (const id of batchIds) result.set(id, emptyCounts());
    for (const row of rows) {
      result.get(row.batchId)![row.status] = Number(row.count);
    }
    return result;
  }
}

export function emptyCounts(): BatchStatusCounts {
  return {
    [RfidCardRequestStatus.PENDING]: 0,
    [RfidCardRequestStatus.APPROVED]: 0,
    [RfidCardRequestStatus.ISSUED]: 0,
    [RfidCardRequestStatus.REJECTED]: 0,
    [RfidCardRequestStatus.CANCELLED]: 0,
  };
}

/** Số suất đã bị giữ = mọi yêu cầu trừ đã huỷ/từ chối */
export function takenFromCounts(counts: BatchStatusCounts): number {
  return (
    counts[RfidCardRequestStatus.PENDING] +
    counts[RfidCardRequestStatus.APPROVED] +
    counts[RfidCardRequestStatus.ISSUED]
  );
}
