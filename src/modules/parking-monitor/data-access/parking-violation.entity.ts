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
import {
  ParkingViolationStatus,
  ViolationReason,
} from '../util/parking-monitor.constants';
import type { ScoredCandidate } from '../util/identify.util';
import type { DeviationMetrics } from '../util/pdi.util';
import { MonitorZone } from './monitor-zone.entity';

export interface ViolationMeasurement extends DeviationMetrics {
  pdi: number;
  headingDeg: number;
}

export interface ViolationMetricsRecord {
  detected: ViolationMeasurement | null;
  // Chốt lúc hết ân hạn: PDI trung vị + số mẫu đã xét
  final: { pdi: number; level: number; samples: number } | null;
}

// Một lần vi phạm đậu xe của một xe (một track), từ lúc xác nhận tới lúc kết thúc
@Entity('parking_violations')
@Index('IDX_parking_violations_zone_status', ['zoneId', 'status'])
@Index('IDX_parking_violations_user_detected', ['userId', 'detectedAt'])
// Mỗi lượt gửi xe chỉ bị trừ điểm đậu lệch tối đa 1 lần
@Index('UQ_parking_violations_penalized_session', ['parkingSessionId'], {
  unique: true,
  where: `parking_session_id IS NOT NULL AND status = 'PENALIZED'`,
})
export class ParkingViolation {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'zone_id', type: 'uuid' })
  zoneId!: string;

  @ManyToOne(() => MonitorZone, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'zone_id' })
  zone?: MonitorZone;

  @Column({ name: 'track_id', type: 'varchar' })
  trackId!: string;

  @Column({ name: 'cell_index', type: 'int', nullable: true })
  cellIndex!: number | null;

  @Column({ name: 'grid_row', type: 'int', nullable: true })
  gridRow!: number | null;

  @Column({ name: 'grid_col', type: 'int', nullable: true })
  gridCol!: number | null;

  @Column({ name: 'status', type: 'varchar' })
  status!: ParkingViolationStatus;

  get trangThai(): ParkingViolationStatus {
    return this.status;
  }
  set trangThai(val: ParkingViolationStatus) {
    this.status = val;
  }

  @Column({ name: 'reason', type: 'varchar', nullable: true })
  reason!: ViolationReason | null;

  // Mức 1-3 (ước tính lúc phát hiện, chốt lại lúc hết ân hạn)
  @Column({ name: 'level', type: 'smallint', nullable: true })
  level!: number | null;

  get mucDo(): number | null {
    return this.level;
  }
  set mucDo(val: number | null) {
    this.level = val;
  }

  @Column({ name: 'metrics', type: 'jsonb' })
  metrics!: ViolationMetricsRecord;

  @Column({ name: 'parking_session_id', type: 'uuid', nullable: true })
  parkingSessionId!: string | null;

  @Column({ name: 'vehicle_id', type: 'int', nullable: true })
  vehicleId!: number | null;

  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId!: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id' })
  user?: User | null;

  @Column({ name: 'plate_text', type: 'varchar', nullable: true })
  plateText!: string | null;

  get bienSo(): string | null {
    return this.plateText;
  }
  set bienSo(val: string | null) {
    this.plateText = val;
  }

  @Column({ name: 'identify_confidence', type: 'float', nullable: true })
  identifyConfidence!: number | null;

  @Column({ name: 'identify_candidates', type: 'jsonb', nullable: true })
  identifyCandidates!: ScoredCandidate[] | null;

  // Bị ép đậu lệch bởi xe bên cạnh đến trước (giảm 1 mức)
  @Column({ name: 'forced_by_violation_id', type: 'uuid', nullable: true })
  forcedByViolationId!: string | null;

  @Column({ name: 'detected_at', type: 'timestamptz' })
  detectedAt!: Date;

  @Column({ name: 'warned_at', type: 'timestamptz', nullable: true })
  warnedAt!: Date | null;

  @Column({ name: 'deadline_at', type: 'timestamptz', nullable: true })
  deadlineAt!: Date | null;

  get hanChot(): Date | null {
    return this.deadlineAt;
  }
  set hanChot(val: Date | null) {
    this.deadlineAt = val;
  }

  @Column({ name: 'reminded_at', type: 'timestamptz', nullable: true })
  remindedAt!: Date | null;

  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt!: Date | null;

  // Ảnh minh chứng (data URI, đã làm mờ mặt người) - nặng nên chỉ select ở màn chi tiết
  @Column({
    name: 'evidence_image',
    type: 'text',
    nullable: true,
    select: false,
  })
  evidenceImage?: string | null;

  @Column({
    name: 'evidence_birdseye',
    type: 'text',
    nullable: true,
    select: false,
  })
  evidenceBirdseye?: string | null;

  @Column({ name: 'final_image', type: 'text', nullable: true, select: false })
  finalImage?: string | null;

  @Column({ name: 'plate_image', type: 'text', nullable: true, select: false })
  plateImage?: string | null;

  @Column({ name: 'reputation_event_id', type: 'uuid', nullable: true })
  reputationEventId!: string | null;

  @Column({ name: 'complaint_id', type: 'uuid', nullable: true })
  complaintId!: string | null;

  @Column({ name: 'reviewed_by', type: 'int', nullable: true })
  reviewedBy!: number | null;

  @Column({ name: 'note', type: 'text', nullable: true })
  note!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
