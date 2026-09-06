import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ReputationEvent, ReputationEntry } from './reputation-event.entity';

@Injectable()
export class ReputationRepository {
  constructor(
    @InjectRepository(ReputationEvent)
    private readonly repository: Repository<ReputationEvent>,
  ) {}

  findByUserId(userId: number | string): Promise<ReputationEvent[]> {
    return this.repository.find({
      where: { userId: Number(userId) },
      order: { timestamp: 'ASC' },
    });
  }

  // Reputation entries are append-only: create new rows, never update in place.
  append(entry: ReputationEntry): Promise<ReputationEntry> {
    return this.repository.save(entry);
  }
}
