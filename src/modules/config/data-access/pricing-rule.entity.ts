import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity('pricing_rules')
export class PricingRuleEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'varchar', length: 50 })
  vehicleType!: string; // 'motorcycle' | 'car'

  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  basePrice!: number;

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
