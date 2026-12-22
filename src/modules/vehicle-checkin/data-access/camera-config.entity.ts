import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CameraType } from '../util/vehicle-checkin.constants';
import { ReputationEvent } from '../../reputation/data-access/reputation-event.entity';

@Entity('camera_configs')
export class CameraConfig {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'camera_code', type: 'varchar', unique: true })
  cameraCode!: string;

  @Column({
    name: 'type',
    type: 'varchar',
    default: CameraType.ENTRY_GATE,
  })
  type!: CameraType;

  @Column({ name: 'gate_id', type: 'varchar', nullable: true })
  gateId?: string | null;

  @Column({ name: 'roi_region', type: 'text', nullable: true })
  roiRegion?: string | null;

  @Column({
    name: 'angle_threshold',
    type: 'float',
    nullable: true,
  })
  angleThreshold?: number | null;

  @Column({ name: 'ip_camera', type: 'varchar', nullable: true })
  ipCamera?: string | null;

  // Tên board khi bắt hotspot (vd esp32-E4A8F0), không đổi theo IP - nút quét dựa vào đây tìm lại IP
  @Column({ name: 'device_name', type: 'varchar', nullable: true })
  deviceName?: string | null;

  // MJPEG xem trực tiếp trên web (ESP32-CAM: http://<ip>:81/stream) - chỉ camera khuôn mặt cần
  @Column({ name: 'stream_url', type: 'varchar', nullable: true })
  streamUrl?: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @OneToMany(() => ReputationEvent, (event) => event.camera)
  reputationEvents?: ReputationEvent[];
}
