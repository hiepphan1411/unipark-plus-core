import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, EntityManager, Repository } from 'typeorm';
import { RfidCard } from '../../vehicle-checkin/data-access/rfid-card.entity';
import { RfidCardHistory } from './rfid-card-history.entity';
import { RfidCardAction } from '../util/admin.constants';
import type { RfidListStatusFilter } from '../dto/admin-rfid.dto';

@Injectable()
export class AdminRfidRepository {
  constructor(
    @InjectRepository(RfidCard) private readonly cards: Repository<RfidCard>,
    @InjectRepository(RfidCardHistory)
    private readonly history: Repository<RfidCardHistory>,
  ) {}

  findPage(
    filter: { q?: string; status?: RfidListStatusFilter },
    page: number,
    limit: number,
  ): Promise<[RfidCard[], number]> {
    const qb = this.cards
      .createQueryBuilder('card')
      .leftJoinAndSelect('card.user', 'user');
    const keyword = filter.q?.trim();
    if (keyword) {
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('card.cardUid ILIKE :kw', { kw: `%${keyword}%` })
            .orWhere('user.fullName ILIKE :kw')
            .orWhere('user.email ILIKE :kw'),
        ),
      );
    }
    if (filter.status === 'active') {
      qb.andWhere('card.isActive = true AND card.lockedAt IS NULL');
    } else if (filter.status === 'locked') {
      qb.andWhere('card.isActive = true AND card.lockedAt IS NOT NULL');
    } else if (filter.status === 'lost') {
      qb.andWhere('card.isActive = false AND card.lostAt IS NOT NULL');
    } else if (filter.status === 'inactive') {
      qb.andWhere('card.isActive = false');
    }
    return qb
      .orderBy('card.updatedAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
  }

  findByUid(
    cardUid: string,
    manager?: EntityManager,
  ): Promise<RfidCard | null> {
    const repo = manager ? manager.getRepository(RfidCard) : this.cards;
    return repo.findOne({ where: { cardUid }, relations: { user: true } });
  }

  // Khóa dòng thẻ để 2 người gán cùng UID một lúc không lọt qua
  lockByUid(manager: EntityManager, cardUid: string): Promise<RfidCard | null> {
    return manager
      .createQueryBuilder(RfidCard, 'card')
      .setLock('pessimistic_write')
      .where('card.cardUid = :cardUid', { cardUid })
      .getOne();
  }

  saveCard(manager: EntityManager, card: RfidCard): Promise<RfidCard> {
    return manager.save(RfidCard, card);
  }

  async addHistory(
    manager: EntityManager,
    entry: {
      cardUid: string;
      userId: number | null;
      action: RfidCardAction;
      actorId: number;
      note?: string | null;
    },
  ): Promise<void> {
    await manager.insert(RfidCardHistory, {
      ...entry,
      note: entry.note ?? null,
    });
  }

  findHistory(
    cardUid: string | undefined,
    page: number,
    limit: number,
  ): Promise<[RfidCardHistory[], number]> {
    return this.history.findAndCount({
      where: cardUid ? { cardUid } : {},
      relations: { user: true, actor: true },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }
}
