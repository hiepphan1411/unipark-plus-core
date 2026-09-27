import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../auth/data-access/user.entity';
import { RfidCardAction } from '../util/admin.constants';

// Nhật ký gán/thu hồi thẻ - chỉ ghi thêm, dùng cho màn "Lịch sử gán thẻ"
@Entity('rfid_card_history')
@Index('IDX_rfid_card_history_card_uid_created_at', ['cardUid', 'createdAt'])
export class RfidCardHistory {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'card_uid', type: 'varchar' })
  cardUid!: string;

  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId!: number | null;

  @Column({ name: 'action', type: 'varchar' })
  action!: RfidCardAction;

  @Column({ name: 'actor_id', type: 'int', nullable: true })
  actorId!: number | null;

  @Column({ name: 'note', type: 'text', nullable: true })
  note!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt!: Date;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id' })
  user?: User | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'actor_id' })
  actor?: User | null;
}
