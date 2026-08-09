import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ReputationEntry } from './reputation-entry.entity';

@Injectable()
export class ReputationRepository {
  constructor(
    @InjectRepository(ReputationEntry)
    private readonly repository: Repository<ReputationEntry>,
  ) {}

  findByUserId(userId: string): Promise<ReputationEntry[]> {
    return this.repository.find({
      where: { userId },
      order: { createdAt: 'ASC' },
    });
  }

  // Reputation entries are append-only: create new rows, never update in place.
  append(entry: ReputationEntry): Promise<ReputationEntry> {
    return this.repository.save(entry);
  }
}
