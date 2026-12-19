import {
  Entity,
  Column,
  Index,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

export const PRICING_VEHICLE_TYPE_UNIQUE_INDEX =
  'UQ_pricing_rules_vehicle_type';

@Entity('pricing_rules')
@Index(PRICING_VEHICLE_TYPE_UNIQUE_INDEX, ['vehicleType'], { unique: true })
export class PricingRuleEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'varchar', length: 50 })
  vehicleType!: string; // 'motorcycle' | 'car'

  // Phí phẳng mỗi lượt (PricingService.calculateCharge) - không còn tính theo giờ
  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  basePrice!: number;

  // Phạt cộng thêm khi xe còn trong bãi lúc 0h (giờ vào và giờ ra khác ngày theo giờ VN)
  @Column({ type: 'decimal', precision: 10, scale: 2, default: 15000 })
  overnightPenalty!: number;

  // maxHours/overtimeFee/nightPrice/nightStart/EndHour: cách tính cũ, giữ cột để không mất dữ
  // liệu đã cấu hình nhưng calculateCharge không còn dùng
  @Column({ type: 'int', default: 4 })
  maxHours!: number;

  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  overtimeFee!: number;

  // Giá ban đêm - dùng thay basePrice khi giờ checkout rơi vào khung [nightStartHour, nightEndHour).
  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  nightPrice!: number;

  @Column({ type: 'int', default: 22 })
  nightStartHour!: number;

  @Column({ type: 'int', default: 6 })
  nightEndHour!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
