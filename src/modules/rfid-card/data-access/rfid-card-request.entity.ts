import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../auth/data-access/user.entity';
import { RfidCardBatch } from './rfid-card-batch.entity';
import {
  RfidCardRequestStatus,
  RfidCardRequestType,
} from '../util/rfid-card.constants';

// Yêu cầu cấp thẻ của một tài khoản trong một đợt
@Entity('rfid_card_requests')
@Index('IDX_rfid_card_requests_batch_status', ['batchId', 'status'])
// Chặn ở tầng DB: mỗi tài khoản chỉ có 1 yêu cầu đang chờ/đã duyệt, kể cả khi bấm 2 lần cùng lúc
@Index('UQ_rfid_card_requests_user_open', ['userId'], {
  unique: true,
  where: `"status" IN ('PENDING', 'APPROVED')`,
})
export class RfidCardRequest {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'batch_id', type: 'uuid' })
  batchId!: string;

  @Column({ name: 'user_id', type: 'int' })
  userId!: number;

  @Column({ name: 'type', type: 'varchar', length: 20 })
  type!: RfidCardRequestType;

  @Column({
    name: 'status',
    type: 'varchar',
    length: 20,
    default: RfidCardRequestStatus.PENDING,
  })
  status!: RfidCardRequestStatus;

  @Column({ name: 'note', type: 'text', nullable: true })
  note!: string | null;

  /** UID thẻ đã báo mất mà yêu cầu này thay thế */
  @Column({ name: 'replaced_card_uid', type: 'varchar', nullable: true })
  replacedCardUid!: string | null;

  /** UID thẻ đã cấp - chỉ có khi status = ISSUED */
  @Column({ name: 'card_uid', type: 'varchar', nullable: true })
  cardUid!: string | null;

  @Column({ name: 'reject_reason', type: 'text', nullable: true })
  rejectReason!: string | null;

  @Column({ name: 'processed_by', type: 'int', nullable: true })
  processedBy!: number | null;

  @Column({
    name: 'approved_at',
    type: 'timestamp with time zone',
    nullable: true,
  })
  approvedAt!: Date | null;

  @Column({
    name: 'issued_at',
    type: 'timestamp with time zone',
    nullable: true,
  })
  issuedAt!: Date | null;

  @Column({
    name: 'rejected_at',
    type: 'timestamp with time zone',
    nullable: true,
  })
  rejectedAt!: Date | null;

  @Column({
    name: 'cancelled_at',
    type: 'timestamp with time zone',
    nullable: true,
  })
  cancelledAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt!: Date;

  // RESTRICT: đợt đã có người đăng ký thì không xoá được (chỉ đóng)
  @ManyToOne(() => RfidCardBatch, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'batch_id' })
  batch?: RfidCardBatch;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'processed_by' })
  processor?: User | null;
}
