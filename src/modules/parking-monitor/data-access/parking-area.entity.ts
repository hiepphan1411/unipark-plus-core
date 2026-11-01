import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { MonitorRules } from '../util/parking-monitor.constants';
import { MonitorZone } from './monitor-zone.entity';

// Nhà xe - gom các vùng giám sát; ngưỡng mặc định của nhà xe áp cho mọi vùng chưa ghi đè
@Entity('parking_areas')
export class ParkingArea {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'code', type: 'varchar', unique: true })
  code!: string;

  get maNhaXe(): string {
    return this.code;
  }
  set maNhaXe(val: string) {
    this.code = val;
  }

  @Column({ name: 'name', type: 'varchar' })
  name!: string;

  get tenNhaXe(): string {
    return this.name;
  }
  set tenNhaXe(val: string) {
    this.name = val;
  }

  @Column({ name: 'description', type: 'text', nullable: true })
  description!: string | null;

  @Column({ name: 'default_rules', type: 'jsonb', nullable: true })
  defaultRules!: Partial<MonitorRules> | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @OneToMany(() => MonitorZone, (zone) => zone.area)
  zones?: MonitorZone[];
}
