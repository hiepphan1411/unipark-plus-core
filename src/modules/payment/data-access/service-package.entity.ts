import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  PackageTargetRole,
  WALLET_MONEY_COLUMN_PRECISION,
  WALLET_MONEY_COLUMN_SCALE,
} from '../util/payment.constants';
import { ParkingSession } from '../../vehicle-checkin/data-access/parking-session.entity';

@Entity('service_packages')
export class ServicePackage {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'name', type: 'varchar' })
  name!: string;

  // Alias tương thích với Class Diagram (packageName, tenGoi)
  get packageName(): string {
    return this.name;
  }
  set packageName(val: string) {
    this.name = val;
  }

  get tenGoi(): string {
    return this.name;
  }
  set tenGoi(val: string) {
    this.name = val;
  }

  @Column('decimal', {
    name: 'price',
    precision: WALLET_MONEY_COLUMN_PRECISION,
    scale: WALLET_MONEY_COLUMN_SCALE,
  })
  price!: string;

  // Alias tiếng Việt theo Class Diagram
  get gia(): string {
    return this.price;
  }
  set gia(val: string) {
    this.price = val;
  }

  @Column({ name: 'duration_days', type: 'int' })
  durationDays!: number;

  // Alias tiếng Việt theo Class Diagram
  get soNgay(): number {
    return this.durationDays;
  }
  set soNgay(val: number) {
    this.durationDays = val;
  }

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  // Đối tượng được mua gói - 'all' cho mọi SV/GV
  @Column({
    name: 'target_role',
    type: 'varchar',
    default: PackageTargetRole.ALL,
  })
  targetRole!: PackageTargetRole;

  @Column({ name: 'description', type: 'text', nullable: true })
  description!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @OneToMany(() => ParkingSession, (session) => session.servicePackage)
  parkingSessions?: ParkingSession[];
}
