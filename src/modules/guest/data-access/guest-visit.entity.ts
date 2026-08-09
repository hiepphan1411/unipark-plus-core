import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { GuestVisitStatus } from '../util/guest.constants';

@Entity('guest_visits')
export class GuestVisit {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  guestName!: string;

  @Column()
  hostName!: string;

  @Column({ nullable: true })
  vehiclePlate?: string;

  @Column({ type: 'varchar', default: GuestVisitStatus.PENDING })
  status!: GuestVisitStatus;

  @CreateDateColumn()
  createdAt!: Date;
}
