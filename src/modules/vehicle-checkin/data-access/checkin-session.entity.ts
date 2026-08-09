import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CheckinStatus } from '../util/vehicle-checkin.constants';

@Entity('checkin_sessions')
export class CheckinSession {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  vehicleId!: string;

  @Column({ type: 'varchar', default: CheckinStatus.CHECKED_IN })
  status!: CheckinStatus;

  @CreateDateColumn()
  checkedInAt!: Date;

  @Column({ type: 'timestamp', nullable: true })
  checkedOutAt?: Date;
}
