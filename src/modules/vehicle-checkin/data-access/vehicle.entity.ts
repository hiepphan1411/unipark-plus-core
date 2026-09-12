import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../auth/data-access/user.entity';
import { CheckinSession } from './checkin-session.entity';

@Entity('vehicles')
export class Vehicle {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'plate', unique: true })
  plate!: string;

  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId?: number | null;

  // Giữ alias tương thích ngược với ownerId
  get ownerId(): number | undefined {
    return this.userId ?? undefined;
  }
  set ownerId(val: number | undefined) {
    this.userId = val ?? null;
  }

  @Column({ name: 'vehicle_type', type: 'varchar', nullable: true })
  vehicleType?: string | null;

  @Column({ name: 'brand_name', type: 'varchar', nullable: true })
  brandName?: string | null;

  // Xe mặc định của chủ xe - hiển thị đầu danh sách và dùng cho phiên đỗ gợi ý.
  @Column({ name: 'is_default', type: 'boolean', default: false })
  isDefault!: boolean;

  @Column({ name: 'is_delete', type: 'boolean', default: false })
  isDelete!: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @ManyToOne(() => User, (user) => user.vehicles, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @OneToMany(() => CheckinSession, (session) => session.vehicle)
  checkinSessions?: CheckinSession[];
}
