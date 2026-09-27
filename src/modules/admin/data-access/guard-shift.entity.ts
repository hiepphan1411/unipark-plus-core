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
import { ShiftKind } from '../util/admin.constants';

// Ca trực của bảo vệ - giờ lưu dạng 'HH:mm' theo giờ VN, ca qua đêm khi end < start
@Entity('guard_shifts')
@Index('IDX_guard_shifts_date', ['shiftDate'])
@Index('IDX_guard_shifts_guard_date', ['guardId', 'shiftDate'])
export class GuardShift {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'guard_id', type: 'int' })
  guardId!: number;

  @Column({ name: 'shift_date', type: 'date' })
  shiftDate!: string;

  @Column({ name: 'start_time', type: 'varchar', length: 5 })
  startTime!: string;

  @Column({ name: 'end_time', type: 'varchar', length: 5 })
  endTime!: string;

  @Column({ name: 'location', type: 'varchar', nullable: true })
  location!: string | null;

  @Column({ name: 'kind', type: 'varchar', default: ShiftKind.REGULAR })
  kind!: ShiftKind;

  @Column({ name: 'note', type: 'text', nullable: true })
  note!: string | null;

  @Column({ name: 'created_by', type: 'int', nullable: true })
  createdBy!: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt!: Date;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'guard_id' })
  guard?: User;
}
