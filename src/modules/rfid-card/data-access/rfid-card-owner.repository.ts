import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Not, IsNull, Repository } from 'typeorm';
import { User } from '../../auth/data-access/user.entity';
import { RfidCard } from '../../vehicle-checkin/data-access/rfid-card.entity';
import { RfidCardHistory } from '../../admin/data-access/rfid-card-history.entity';
import { RfidCardAction } from '../../admin/util/admin.constants';

// Thẻ RFID nhìn từ phía chủ thẻ: chỉ truy vấn theo user_id, không bao giờ trả thẻ của người khác
@Injectable()
export class RfidCardOwnerRepository {
  constructor(
    @InjectRepository(RfidCard) private readonly cards: Repository<RfidCard>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  /** Tên in trên thẻ ở app */
  async findHolderName(userId: number): Promise<string | null> {
    const user = await this.users.findOne({
      where: { id: userId },
      select: { id: true, fullName: true },
    });
    return user?.fullName ?? null;
  }

  findUser(userId: number): Promise<User | null> {
    return this.users.findOne({ where: { id: userId } });
  }

  /** Thẻ đang dùng/đang khoá trước, thẻ đã mất/thu hồi sau; trong từng nhóm mới cấp trước */
  findByUser(userId: number): Promise<RfidCard[]> {
    return this.cards
      .createQueryBuilder('card')
      .where('card.userId = :userId', { userId })
      .orderBy('card.isActive', 'DESC')
      .addOrderBy('COALESCE(card.issuedAt, card.createdAt)', 'DESC')
      .getMany();
  }

  hasUsableCard(userId: number, manager?: EntityManager): Promise<boolean> {
    const repo = manager ? manager.getRepository(RfidCard) : this.cards;
    return repo.exists({ where: { userId, isActive: true } });
  }

  findLatestLost(
    userId: number,
    manager?: EntityManager,
  ): Promise<RfidCard | null> {
    const repo = manager ? manager.getRepository(RfidCard) : this.cards;
    return repo.findOne({
      where: { userId, lostAt: Not(IsNull()) },
      order: { lostAt: 'DESC' },
    });
  }

  // Khoá dòng thẻ của đúng chủ - bấm Khoá và Báo mất cùng lúc không ghi đè lẫn nhau
  lockOwnedCard(
    manager: EntityManager,
    cardId: string,
    userId: number,
  ): Promise<RfidCard | null> {
    return manager
      .createQueryBuilder(RfidCard, 'card')
      .setLock('pessimistic_write')
      .where('card.id = :cardId AND card.userId = :userId', { cardId, userId })
      .getOne();
  }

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

  /** Một người một thẻ còn hiệu lực - cấp thẻ mới thì vô hiệu các thẻ còn lại */
  async deactivateOthers(
    manager: EntityManager,
    userId: number,
    keepCardId: string,
  ): Promise<void> {
    await manager
      .createQueryBuilder()
      .update(RfidCard)
      .set({ isActive: false })
      .where('userId = :userId AND id != :keepCardId AND isActive = true', {
        userId,
        keepCardId,
      })
      .execute();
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
}
