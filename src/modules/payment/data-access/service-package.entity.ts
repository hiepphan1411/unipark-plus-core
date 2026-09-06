import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CheckinSession } from '../../vehicle-checkin/data-access/checkin-session.entity';

@Entity('service_packages')
export class ServicePackage {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'package_name', type: 'varchar' })
  packageName!: string;

  @Column({ name: 'price', type: 'decimal', precision: 12, scale: 2 })
  price!: string;

  @Column({ name: 'duration_days', type: 'int' })
  durationDays!: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @OneToMany(() => CheckinSession, (session) => session.servicePackage)
  checkinSessions?: CheckinSession[];
}
