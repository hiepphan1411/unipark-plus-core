import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CheckinStatus } from '../util/vehicle-checkin.constants';
import { Vehicle } from './vehicle.entity';
import { ServicePackage } from '../../payment/data-access/service-package.entity';

@Entity('checkin_sessions')
export class CheckinSession {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'vehicle_id', type: 'int' })
  vehicleId!: number;

  @Column({ name: 'package_id', type: 'uuid', nullable: true })
  packageId?: string | null;

  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId?: number | null;

  @CreateDateColumn({ name: 'entry_time' })
  entryTime!: Date;

  @Column({ name: 'exit_time', type: 'timestamp', nullable: true })
  exitTime?: Date | null;

  @Column({
    name: 'fee_charged',
    type: 'decimal',
    precision: 12,
    scale: 2,
    nullable: true,
  })
  feeCharged?: string | null;

  // Alias tương thích ngược feeToBePaid
  get feeToBePaid(): number | null {
    return this.feeCharged ? Number(this.feeCharged) : null;
  }
  set feeToBePaid(val: number | null) {
    this.feeCharged = val != null ? String(val) : null;
  }

  @Column({
    name: 'status',
    type: 'varchar',
    default: CheckinStatus.CHECKED_IN,
  })
  status!: CheckinStatus;

  @Column({ name: 'entry_plate', type: 'varchar' })
  entryPlate!: string;

  @Column({ name: 'exit_plate', type: 'varchar', nullable: true })
  exitPlate?: string | null;

  @Column({ name: 'entry_image', type: 'text', nullable: true })
  entryImage?: string | null;

  @Column({ name: 'exit_image', type: 'text', nullable: true })
  exitImage?: string | null;

  @Column({ name: 'card_uid', type: 'varchar', nullable: true })
  cardUid?: string | null;

  @Column({ name: 'entry_confirmed_at', type: 'timestamp', nullable: true })
  entryConfirmedAt?: Date | null;

  @ManyToOne(() => Vehicle, (vehicle) => vehicle.checkinSessions, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'vehicle_id' })
  vehicle?: Vehicle;

  @ManyToOne(() => ServicePackage, (pkg) => pkg.checkinSessions, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'package_id' })
  servicePackage?: ServicePackage;
}

export { CheckinSession as ParkingSession };
