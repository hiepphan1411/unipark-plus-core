import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Transaction } from './transaction.entity';
import { TransactionStatus, TransactionType } from '../util/payment.constants';

@Injectable()
export class TransactionRepository {
  constructor(
    @InjectRepository(Transaction)
    private readonly repository: Repository<Transaction>,
  ) {}

  findById(id: number): Promise<Transaction | null> {
    return this.repository.findOne({ where: { id } });
  }

  findByWalletId(walletId: number): Promise<Transaction[]> {
    return this.repository.find({
      where: { walletId },
      order: { createdAt: 'DESC' },
    });
  }

  findByUserId(userId: number): Promise<Transaction[]> {
    return this.repository.find({ where: { userId } });
  }

  findBySepayTransactionId(
    sepayTransactionId: number,
  ): Promise<Transaction | null> {
    return this.repository.findOne({
      where: { sepayTransactionId: String(sepayTransactionId) },
    });
  }

  findPendingTopupByReferenceCode(
    referenceCode: string,
  ): Promise<Transaction | null> {
    return this.repository.findOne({
      where: {
        referenceCode,
        status: TransactionStatus.PENDING,
        type: TransactionType.TOPUP,
      },
    });
  }

  /** Mọi trạng thái - trang test nạp tiền xem yêu cầu nạp đang ở đâu. */
  findByReferenceCode(referenceCode: string): Promise<Transaction | null> {
    return this.repository.findOne({ where: { referenceCode } });
  }

  findPendingByReferenceCode(
    referenceCode: string,
  ): Promise<Transaction | null> {
    return this.repository.findOne({
      where: {
        referenceCode,
        status: TransactionStatus.PENDING,
      },
    });
  }

  findByWalletIdPaginated(
    walletId: number,
    page: number,
    limit: number,
  ): Promise<[Transaction[], number]> {
    return this.repository.findAndCount({
      where: { walletId },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  findAllPaginated(
    page: number,
    limit: number,
  ): Promise<[Transaction[], number]> {
    return this.repository.findAndCount({
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  create(data: Partial<Transaction>): Promise<Transaction> {
    const entity = this.repository.create(data);
    return this.repository.save(entity);
  }

  save(transaction: Transaction): Promise<Transaction> {
    return this.repository.save(transaction);
  }

  saveWithManager(
    manager: EntityManager,
    transaction: Transaction,
  ): Promise<Transaction> {
    return manager.save(Transaction, transaction);
  }

  createWithManager(
    manager: EntityManager,
    data: Partial<Transaction>,
  ): Promise<Transaction> {
    const entity = manager.create(Transaction, data);
    return manager.save(Transaction, entity);
  }
}
