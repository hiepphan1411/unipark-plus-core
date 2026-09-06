import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ReputationEventType } from '../util/reputation.constants';
import { User } from '../../auth/data-access/user.entity';
import { CameraConfig } from '../../vehicle-checkin/data-access/camera-config.entity';

@Entity('reputation_events')
export class ReputationEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'int' })
  userId!: number;

  @Column({ name: 'camera_id', type: 'uuid', nullable: true })
  cameraId?: string | null;

  @Column({
    name: 'event_type',
    type: 'varchar',
  })
  eventType!: ReputationEventType;

  @Column({ name: 'impact_points', type: 'int' })
  impactPoints!: number;

  // Giữ alias points tương thích ngược
  get points(): number {
    return this.impactPoints;
  }
  set points(val: number) {
    this.impactPoints = val;
  }

  @CreateDateColumn({ name: 'timestamp' })
  timestamp!: Date;

  // Giữ alias createdAt tương thích ngược
  get createdAt(): Date {
    return this.timestamp;
  }
  set createdAt(val: Date) {
    this.timestamp = val;
  }

  @Column({ name: 'evidence_url', type: 'text', nullable: true })
  evidenceUrl?: string | null;

  @Column({ name: 'reason', type: 'varchar', nullable: true })
  reason?: string | null;

  @ManyToOne(() => User, (user) => user.reputationEvents, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @ManyToOne(() => CameraConfig, (camera) => camera.reputationEvents, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'camera_id' })
  camera?: CameraConfig;
}

export { ReputationEvent as ReputationEntry };
