import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../auth/data-access/user.entity';

@Entity('rfid_cards')
export class RfidCard {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'card_uid', unique: true })
  cardUid!: string;

  @Column({ name: 'user_id', type: 'int' })
  userId!: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  /**
   * Chủ thẻ tự khoá tạm trên app. Cổng chỉ nhận thẻ is_active và chưa khoá
   * (VehicleCheckinRepository.findActiveCardByUid).
   */
  @Column({ name: 'locked_at', type: 'timestamptz', nullable: true })
  lockedAt!: Date | null;

  /** Chủ thẻ báo mất - đi kèm is_active = false, không mở lại được */
  @Column({ name: 'lost_at', type: 'timestamptz', nullable: true })
  lostAt!: Date | null;

  /** Lần gán/cấp gần nhất cho chủ hiện tại - UID tái sử dụng nên created_at không đúng ngày cấp */
  @Column({ name: 'issued_at', type: 'timestamptz', nullable: true })
  issuedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @ManyToOne(() => User, (user) => user.rfidCards, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;
}
