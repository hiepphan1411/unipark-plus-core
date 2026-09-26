import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ComplaintSource, ComplaintStatus } from '../util/reputation.constants';
import { User } from '../../auth/data-access/user.entity';
import { ReputationEvent } from './reputation-event.entity';

// Không có hook update - việc đổi trạng thái chỉ đi qua ComplaintService
@Entity('reputation_complaints')
@Index('IDX_reputation_complaints_status_submitted_at', [
  'status',
  'submittedAt',
])
@Index('IDX_reputation_complaints_origin_event_id', ['originEventId'])
// Chốt tầng DB cho luật "mỗi sự kiện chỉ khiếu nại 1 lần" - phiếu SYSTEM_REVIEW không tính
@Index('UQ_reputation_complaints_user_origin_event', ['originEventId'], {
  unique: true,
  where: `"source" = 'USER'`,
})
export class ReputationComplaint {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'int' })
  userId!: number;

  @Column({ name: 'origin_event_id', type: 'uuid' })
  originEventId!: string;

  get suKienGocId(): string {
    return this.originEventId;
  }
  set suKienGocId(val: string) {
    this.originEventId = val;
  }

  @Column({
    name: 'source',
    type: 'varchar',
    default: ComplaintSource.USER,
  })
  source!: ComplaintSource;

  @Column({ name: 'reason', type: 'text' })
  reason!: string;

  get lyDoKhieuNai(): string {
    return this.reason;
  }
  set lyDoKhieuNai(val: string) {
    this.reason = val;
  }

  @Column({ name: 'attachment_url', type: 'varchar', nullable: true })
  attachmentUrl!: string | null;

  get anhDinhKem(): string | null {
    return this.attachmentUrl;
  }
  set anhDinhKem(val: string | null) {
    this.attachmentUrl = val;
  }

  @Column({
    name: 'status',
    type: 'enum',
    enum: ComplaintStatus,
    enumName: 'reputation_complaint_status',
    default: ComplaintStatus.PENDING,
  })
  status!: ComplaintStatus;

  get trangThai(): ComplaintStatus {
    return this.status;
  }
  set trangThai(val: ComplaintStatus) {
    this.status = val;
  }

  @Column({ name: 'handled_by', type: 'int', nullable: true })
  handledBy!: number | null;

  get nguoiXuLy(): number | null {
    return this.handledBy;
  }
  set nguoiXuLy(val: number | null) {
    this.handledBy = val;
  }

  @Column({ name: 'result', type: 'text', nullable: true })
  result!: string | null;

  get ketQua(): string | null {
    return this.result;
  }
  set ketQua(val: string | null) {
    this.result = val;
  }

  @Column({
    name: 'submitted_at',
    type: 'timestamp with time zone',
    default: () => 'now()',
  })
  submittedAt!: Date;

  get thoiGianGui(): Date {
    return this.submittedAt;
  }
  set thoiGianGui(val: Date) {
    this.submittedAt = val;
  }

  @Column({
    name: 'handled_at',
    type: 'timestamp with time zone',
    nullable: true,
  })
  handledAt!: Date | null;

  get thoiGianXuLy(): Date | null {
    return this.handledAt;
  }
  set thoiGianXuLy(val: Date | null) {
    this.handledAt = val;
  }

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @ManyToOne(() => ReputationEvent, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'origin_event_id' })
  originEvent?: ReputationEvent;

  @ManyToOne(() => User, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'handled_by' })
  handler?: User | null;
}
