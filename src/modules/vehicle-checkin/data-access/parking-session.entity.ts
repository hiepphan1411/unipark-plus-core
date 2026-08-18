import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CheckinStatus } from '../util/vehicle-checkin.constants';

@Entity('parking_sessions')
export class ParkingSession {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'int', nullable: true })
  userId!: number | null;

  @Column({ type: 'int' })
  vehicleId!: number;

  @CreateDateColumn()
  entryTime!: Date;

  @Column({ type: 'timestamp', nullable: true })
  exitTime!: Date | null;

  @Column({ type: 'varchar' })
  entryPlate!: string;

  @Column({ type: 'varchar', nullable: true })
  exitPlate!: string | null;

  @Column({ type: 'text', nullable: true })
  entryImage!: string | null;

  @Column({ type: 'text', nullable: true })
  exitImage!: string | null;

  @Column({ type: 'varchar', default: CheckinStatus.CHECKED_IN })
  status!: CheckinStatus;

  @Column({ type: 'numeric', nullable: true })
  feeToBePaid!: number | null;
}
