import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, EntityManager, In, Repository } from 'typeorm';
import { RfidCardRequest } from './rfid-card-request.entity';
import {
  OPEN_REQUEST_STATUSES,
  RfidCardRequestStatus,
} from '../util/rfid-card.constants';

@Injectable()
export class RfidCardRequestRepository {
  constructor(
    @InjectRepository(RfidCardRequest)
    private readonly requests: Repository<RfidCardRequest>,
  ) {}

  findOpenByUser(
    userId: number,
    manager?: EntityManager,
  ): Promise<RfidCardRequest | null> {
    const repo = manager
      ? manager.getRepository(RfidCardRequest)
      : this.requests;
    return repo.findOne({
      where: { userId, status: In(OPEN_REQUEST_STATUSES) },
      relations: { batch: true },
    });
  }

  findRecentByUser(userId: number, limit: number): Promise<RfidCardRequest[]> {
    return this.requests.find({
      where: { userId },
      relations: { batch: true },
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }

  findWithRelations(id: string): Promise<RfidCardRequest | null> {
    return this.requests.findOne({
      where: { id },
      relations: { batch: true, user: true, processor: true },
    });
  }

  lockById(
    manager: EntityManager,
    id: string,
  ): Promise<RfidCardRequest | null> {
    return manager
      .createQueryBuilder(RfidCardRequest, 'req')
      .setLock('pessimistic_write')
      .where('req.id = :id', { id })
      .getOne();
  }

  save(
    manager: EntityManager,
    request: RfidCardRequest,
  ): Promise<RfidCardRequest> {
    return manager.save(RfidCardRequest, request);
  }

  findPage(
    filter: {
      batchId?: string;
      status?: RfidCardRequestStatus;
      q?: string;
    },
    page: number,
    limit: number,
  ): Promise<[RfidCardRequest[], number]> {
    const qb = this.requests
      .createQueryBuilder('req')
      .leftJoinAndSelect('req.user', 'user')
      .leftJoinAndSelect('req.batch', 'batch')
      .leftJoinAndSelect('req.processor', 'processor');
    if (filter.batchId) {
      qb.andWhere('req.batchId = :batchId', { batchId: filter.batchId });
    }
    if (filter.status) {
      qb.andWhere('req.status = :status', { status: filter.status });
    }
    const keyword = filter.q?.trim();
    if (keyword) {
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('user.fullName ILIKE :kw', { kw: `%${keyword}%` })
            .orWhere('user.email ILIKE :kw')
            .orWhere('user.userIdNumber ILIKE :kw')
            .orWhere('req.cardUid ILIKE :kw'),
        ),
      );
    }
    // Yêu cầu chờ duyệt lên đầu, trong cùng trạng thái thì ai đăng ký trước xử lý trước.
    // offset/limit thay cho skip/take: chỉ join many-to-one nên không nhân dòng, còn skip/take sẽ
    // bọc truy vấn con DISTINCT và không sắp xếp được theo biểu thức CASE.
    return qb
      .orderBy(
        `CASE req.status WHEN 'PENDING' THEN 0 WHEN 'APPROVED' THEN 1 ELSE 2 END`,
        'ASC',
      )
      .addOrderBy('req.createdAt', 'ASC')
      .offset((page - 1) * limit)
      .limit(limit)
      .getManyAndCount();
  }
}
