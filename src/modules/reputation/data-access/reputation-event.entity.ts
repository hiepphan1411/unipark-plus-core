import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ReputationEventType } from '../util/reputation.constants';
import { User } from '../../auth/data-access/user.entity';
import { CameraConfig } from '../../vehicle-checkin/data-access/camera-config.entity';
import { ReputationComplaint } from './reputation-complaint.entity';

// APPEND-ONLY: không có hook update, không có UpdateDateColumn - mọi thay đổi điểm là 1 dòng mới
// FK dùng RESTRICT vì CASCADE/SET NULL đều là DELETE/UPDATE ngầm lên sổ
@Entity('reputation_events')
@Index('IDX_reputation_events_user_id_occurred_at', ['userId', 'occurredAt'])
@Index('UQ_reputation_events_chain_seq', ['chainSeq'], {
  unique: true,
  where: '"chain_seq" IS NOT NULL',
})
@Check('CHK_reputation_events_points_after_non_negative', '"points_after" >= 0')
export class ReputationEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'int' })
  userId!: number;

  @Column({ name: 'camera_id', type: 'uuid', nullable: true })
  cameraId!: string | null;

  @Column({
    name: 'event_type',
    type: 'enum',
    enum: ReputationEventType,
    enumName: 'reputation_event_type',
  })
  eventType!: ReputationEventType;

  get loaiSuKien(): ReputationEventType {
    return this.eventType;
  }
  set loaiSuKien(val: ReputationEventType) {
    this.eventType = val;
  }

  @Column({ name: 'impact_points', type: 'int' })
  impactPoints!: number;

  get diemAnhHuong(): number {
    return this.impactPoints;
  }
  set diemAnhHuong(val: number) {
    this.impactPoints = val;
  }

  @Column({ name: 'points_before', type: 'int' })
  pointsBefore!: number;

  get diemTruocKhi(): number {
    return this.pointsBefore;
  }
  set diemTruocKhi(val: number) {
    this.pointsBefore = val;
  }

  @Column({ name: 'points_after', type: 'int' })
  pointsAfter!: number;

  get diemSauKhi(): number {
    return this.pointsAfter;
  }
  set diemSauKhi(val: number) {
    this.pointsAfter = val;
  }

  @Column({ name: 'evidence_url', type: 'varchar', nullable: true })
  evidenceUrl!: string | null;

  get anhMinhChung(): string | null {
    return this.evidenceUrl;
  }
  set anhMinhChung(val: string | null) {
    this.evidenceUrl = val;
  }

  // timestamptz để hiển thị đúng khi server chạy UTC còn người dùng ở UTC+7
  @Column({
    name: 'occurred_at',
    type: 'timestamp with time zone',
    default: () => 'now()',
  })
  occurredAt!: Date;

  get thoiGian(): Date {
    return this.occurredAt;
  }
  set thoiGian(val: Date) {
    this.occurredAt = val;
  }

  @Column({ name: 'handled_by', type: 'int', nullable: true })
  handledBy!: number | null;

  get nguoiXuLy(): number | null {
    return this.handledBy;
  }
  set nguoiXuLy(val: number | null) {
    this.handledBy = val;
  }

  @Column({ name: 'note', type: 'text', nullable: true })
  note!: string | null;

  get ghiChu(): string | null {
    return this.note;
  }
  set ghiChu(val: string | null) {
    this.note = val;
  }

  @Column({ name: 'complaint_id', type: 'uuid', nullable: true })
  complaintId!: string | null;

  get khieuNaiId(): string | null {
    return this.complaintId;
  }
  set khieuNaiId(val: string | null) {
    this.complaintId = val;
  }

  @Column({ name: 'chain_seq', type: 'bigint', nullable: true })
  chainSeq!: string | null;

  @Column({ name: 'prev_hash', type: 'char', length: 64, nullable: true })
  prevHash!: string | null;

  @Column({ name: 'row_hash', type: 'char', length: 64, nullable: true })
  rowHash!: string | null;

  @ManyToOne(() => User, (user) => user.reputationEvents, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @ManyToOne(() => CameraConfig, (camera) => camera.reputationEvents, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'camera_id' })
  camera?: CameraConfig | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'handled_by' })
  handler?: User | null;

  @ManyToOne(() => ReputationComplaint, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'complaint_id' })
  complaint?: ReputationComplaint | null;
}
