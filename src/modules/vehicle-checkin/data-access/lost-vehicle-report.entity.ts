import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Một vụ báo mất xe. Xe còn trong bãi thì hold_active = true: mọi lượt ra của phiên đó bị chặn
 * tới khi bảo vệ kết luận. Mỗi xe chỉ có một vụ đang mở (index một phần, migration 039).
 */
@Entity('lost_vehicle_reports')
@Index('IDX_lost_vehicle_reports_session_hold', ['sessionId', 'holdActive'])
@Index('IDX_lost_vehicle_reports_status', ['status'])
export class LostVehicleReport {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Mã ngắn đọc qua điện thoại cho bảo vệ, ví dụ BM-0007 */
  @Column({ type: 'varchar', length: 16, unique: true })
  code!: string;

  @Column({ name: 'vehicle_id', type: 'int' })
  vehicleId!: number;

  @Column({ type: 'varchar', length: 20 })
  plate!: string;

  /** Chủ xe (null nếu xe khách vãng lai) */
  @Column({ name: 'owner_user_id', type: 'int', nullable: true })
  ownerUserId!: number | null;

  /** Người báo qua app; null = bảo vệ lập hộ ở chốt */
  @Column({ name: 'reporter_user_id', type: 'int', nullable: true })
  reporterUserId!: number | null;

  @Column({
    name: 'reporter_name',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  reporterName!: string | null;

  @Column({
    name: 'reporter_phone',
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  reporterPhone!: string | null;

  @Column({ type: 'text' })
  description!: string;

  @Column({ name: 'session_id', type: 'uuid', nullable: true })
  sessionId!: string | null;

  @Column({ name: 'session_state', type: 'varchar', length: 16 })
  sessionState!: string;

  @Column({ name: 'hold_active', type: 'boolean', default: false })
  holdActive!: boolean;

  @Column({ type: 'varchar', length: 20 })
  status!: string;

  @Column({ name: 'assigned_to', type: 'int', nullable: true })
  assignedTo!: number | null;

  @Column({
    name: 'assigned_name',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  assignedName!: string | null;

  @Column({ type: 'text', nullable: true })
  resolution!: string | null;

  @Column({ name: 'resolved_by', type: 'int', nullable: true })
  resolvedBy!: number | null;

  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
