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
import { GuardLeaveStatus } from '../util/admin.constants';

// Đơn xin nghỉ của bảo vệ, tính trọn ngày theo giờ VN, from_date và to_date đều được nghỉ
@Entity('guard_leave_requests')
@Index('IDX_guard_leave_status_from', ['status', 'fromDate'])
@Index('IDX_guard_leave_guard_from', ['guardId', 'fromDate'])
export class GuardLeaveRequest {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'guard_id', type: 'int' })
  guardId!: number;

  @Column({ name: 'from_date', type: 'date' })
  fromDate!: string;

  @Column({ name: 'to_date', type: 'date' })
  toDate!: string;

  @Column({ name: 'reason', type: 'text' })
  reason!: string;

  @Column({
    name: 'status',
    type: 'varchar',
    default: GuardLeaveStatus.PENDING,
  })
  status!: GuardLeaveStatus;

  @Column({ name: 'reviewed_by', type: 'int', nullable: true })
  reviewedBy!: number | null;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt!: Date | null;

  @Column({ name: 'review_note', type: 'text', nullable: true })
  reviewNote!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt!: Date;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'guard_id' })
  guard?: User;
}
