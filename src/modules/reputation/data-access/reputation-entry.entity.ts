import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ReputationEventType } from '../util/reputation.constants';

// Append-only ledger: rows are never updated or deleted, only inserted.
@Entity('reputation_entries')
export class ReputationEntry {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  userId!: string;

  @Column('int')
  points!: number;

  @Column({ type: 'varchar' })
  eventType!: ReputationEventType;

  @Column({ nullable: true })
  reason?: string;

  @CreateDateColumn()
  createdAt!: Date;
}
