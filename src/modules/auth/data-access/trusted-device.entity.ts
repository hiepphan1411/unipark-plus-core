import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('trusted_devices')
@Index(['userId', 'deviceFingerprint'], { unique: true })
export class TrustedDevice {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column()
  userId!: number;

  @Column()
  deviceFingerprint!: string;

  @Column({ type: 'varchar', nullable: true })
  deviceName!: string | null;

  @Column({ type: 'timestamptz' })
  lastUsedAt!: Date;

  @CreateDateColumn()
  createdAt!: Date;
}
