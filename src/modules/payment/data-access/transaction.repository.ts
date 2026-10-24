import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, EntityManager, Repository } from 'typeorm';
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

  findByIdWithManager(
    manager: EntityManager,
    id: number,
  ): Promise<Transaction | null> {
    return manager.findOne(Transaction, { where: { id } });
  }

  /**
   * Giao dịch mua gói của user tạo trong ±windowMs quanh `at` - dò số tiền thực trả cho bản ghi
   * gói cũ chưa lưu price_paid (mua gói và trừ ví nằm trong cùng một DB transaction).
   */
  findPackagePurchaseNear(
    manager: EntityManager,
    userId: number,
    at: Date,
    windowMs: number,
  ): Promise<Transaction | null> {
    return manager.findOne(Transaction, {
      where: {
        userId,
        type: TransactionType.PACKAGE_PURCHASE,
        status: TransactionStatus.SUCCESS,
        createdAt: Between(
          new Date(at.getTime() - windowMs),
          new Date(at.getTime() + windowMs),
        ),
      },
      order: { createdAt: 'ASC' },
    });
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
