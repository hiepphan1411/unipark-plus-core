import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CameraConfig } from './camera-config.entity';

// Nhóm 1 cặp camera vào/ra thuộc cùng 1 cổng vật lý ("gate") - dùng cho màn hình gộp
// checkin/checkout (mỗi bên trái/phải hiển thị đúng camera của gate đang chọn). unique trên
// entry_camera_id/exit_camera_id đảm bảo 1 camera chỉ thuộc đúng 1 gate (Postgres cho phép
// nhiều NULL nên slot camera chưa gán vẫn hợp lệ).
@Entity('gates')
export class Gate {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'code', type: 'varchar', unique: true })
  code!: string;

  @Column({ name: 'name', type: 'varchar' })
  name!: string;

  @Column({ name: 'entry_camera_id', type: 'uuid', nullable: true, unique: true })
  entryCameraId?: string | null;

  @Column({ name: 'exit_camera_id', type: 'uuid', nullable: true, unique: true })
  exitCameraId?: string | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @ManyToOne(() => CameraConfig, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'entry_camera_id' })
  entryCamera?: CameraConfig | null;

  @ManyToOne(() => CameraConfig, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'exit_camera_id' })
  exitCamera?: CameraConfig | null;
}
