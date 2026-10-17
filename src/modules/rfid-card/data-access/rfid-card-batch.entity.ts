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

// Đợt đăng ký thẻ RFID: thẻ được in theo lô nên chỉ nhận đăng ký trong khung thời gian quản trị mở
@Entity('rfid_card_batches')
@Index('IDX_rfid_card_batches_registration_window', [
  'registrationStartAt',
  'registrationEndAt',
])
export class RfidCardBatch {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'name', type: 'varchar', length: 120 })
  name!: string;

  @Column({ name: 'description', type: 'text', nullable: true })
  description!: string | null;

  @Column({ name: 'registration_start_at', type: 'timestamp with time zone' })
  registrationStartAt!: Date;

  @Column({ name: 'registration_end_at', type: 'timestamp with time zone' })
  registrationEndAt!: Date;

  /** null = không giới hạn số suất */
  @Column({ name: 'capacity', type: 'int', nullable: true })
  capacity!: number | null;

  /** Nơi/thời gian nhận thẻ, hiện cho người đăng ký sau khi được duyệt */
  @Column({ name: 'pickup_info', type: 'text', nullable: true })
  pickupInfo!: string | null;

  /** Quản trị đóng sớm - khác null là đợt ngừng nhận đăng ký dù chưa tới hạn */
  @Column({
    name: 'closed_at',
    type: 'timestamp with time zone',
    nullable: true,
  })
  closedAt!: Date | null;

  @Column({ name: 'created_by', type: 'int', nullable: true })
  createdBy!: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt!: Date;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by' })
  creator?: User | null;

  get tenDot(): string {
    return this.name;
  }
  set tenDot(val: string) {
    this.name = val;
  }

  get soLuong(): number | null {
    return this.capacity;
  }
  set soLuong(val: number | null) {
    this.capacity = val;
  }
}
