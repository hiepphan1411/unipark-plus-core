import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Transaction } from './transaction.entity';

@Injectable()
export class TransactionRepository {
  constructor(
    @InjectRepository(Transaction)
    private readonly repository: Repository<Transaction>,
  ) {}

  findById(id: string): Promise<Transaction | null> {
    return this.repository.findOne({ where: { id } });
  }

  findByUserId(userId: string): Promise<Transaction[]> {
    return this.repository.find({ where: { userId } });
  }

  save(transaction: Transaction): Promise<Transaction> {
    return this.repository.save(transaction);
  }
}
