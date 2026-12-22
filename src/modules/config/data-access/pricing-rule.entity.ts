import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export const PRICING_EFFECTIVE_FROM_INDEX = 'UQ_pricing_rules_effective_from';

@Entity('pricing_rules')
@Index(PRICING_EFFECTIVE_FROM_INDEX, ['effectiveFrom'], { unique: true })
export class PricingRuleEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'varchar', length: 100, default: 'Biểu giá ban đầu' })
  name!: string;

  // Giá cũ không có lịch sử hiệu lực có thể để trống mốc này.
  @Column({ type: 'timestamptz', nullable: true })
  effectiveFrom!: Date | null;

  @Column({ type: 'varchar', length: 50 })
  vehicleType!: string; // 'motorcycle' | 'car'

  // Phí phẳng mỗi lượt (PricingService.calculateCharge) - không còn tính theo giờ
  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  basePrice!: string;

  // Phạt cộng thêm khi xe còn trong bãi lúc 0h (giờ vào và giờ ra khác ngày theo giờ VN)
  @Column({ type: 'decimal', precision: 10, scale: 2, default: 15000 })
  overnightPenalty!: string;

  // maxHours/overtimeFee/nightPrice/nightStart/EndHour: cách tính cũ, giữ cột để không mất dữ
  // liệu đã cấu hình nhưng calculateCharge không còn dùng
  @Column({ type: 'int', default: 4 })
  maxHours!: number;

  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  overtimeFee!: string;

  // Giá ban đêm - dùng thay basePrice khi giờ checkout rơi vào khung [nightStartHour, nightEndHour).
  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  nightPrice!: string;

  @Column({ type: 'int', default: 22 })
  nightStartHour!: number;

  @Column({ type: 'int', default: 6 })
  nightEndHour!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
