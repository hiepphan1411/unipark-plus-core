import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Wallet } from './wallet.entity';

@Injectable()
export class WalletRepository {
  constructor(
    @InjectRepository(Wallet)
    private readonly repository: Repository<Wallet>,
  ) {}

  findById(id: number): Promise<Wallet | null> {
    return this.repository.findOne({ where: { id } });
  }

  findByUserId(userId: number): Promise<Wallet | null> {
    return this.repository.findOne({ where: { userId } });
  }

  async findOrCreateByUserId(userId: number): Promise<Wallet> {
    const existing = await this.findByUserId(userId);
    if (existing) {
      return existing;
    }

    try {
      const wallet = this.repository.create({ userId, balance: '0' });
      return await this.repository.save(wallet);
    } catch {
      // Race: một request khác đã tạo ví cho user này giữa lúc kiểm tra và lúc insert
      // (chặn bởi unique constraint trên userId) - đọc lại thay vì để lỗi văng ra ngoài.
      const winner = await this.findByUserId(userId);
      if (winner) {
        return winner;
      }
      throw new Error(`Failed to create or fetch wallet for user ${userId}`);
    }
  }

  // Khóa dòng ví bằng SELECT ... FOR UPDATE trong 1 DB transaction, để tránh race condition
  // khi nhiều request cùng đọc/ghi số dư đồng thời.
  lockByUserId(manager: EntityManager, userId: number): Promise<Wallet | null> {
    return manager
      .createQueryBuilder(Wallet, 'wallet')
      .setLock('pessimistic_write')
      .where('wallet.userId = :userId', { userId })
      .getOne();
  }

  lockById(manager: EntityManager, id: number): Promise<Wallet | null> {
    return manager
      .createQueryBuilder(Wallet, 'wallet')
      .setLock('pessimistic_write')
      .where('wallet.id = :id', { id })
      .getOne();
  }

  save(manager: EntityManager, wallet: Wallet): Promise<Wallet> {
    return manager.save(Wallet, wallet);
  }
}
