import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** Dòng thời gian của một vụ báo mất - append-only (trigger chặn sửa/xoá, migration 039). */
@Entity('lost_vehicle_report_events')
@Index('IDX_lost_vehicle_report_events_report', ['reportId'])
export class LostVehicleReportEvent {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id!: string;

  @Column({ name: 'report_id', type: 'uuid' })
  reportId!: string;

  @Column({ type: 'varchar', length: 30 })
  action!: string;

  /** null = hệ thống tự ghi (giữ xe, chặn lượt ra) */
  @Column({ name: 'actor_user_id', type: 'int', nullable: true })
  actorUserId!: number | null;

  @Column({ name: 'actor_name', type: 'varchar', length: 120, nullable: true })
  actorName!: string | null;

  @Column({ type: 'text', nullable: true })
  note!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
