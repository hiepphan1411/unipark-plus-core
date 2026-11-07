import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CameraConfig } from '../../vehicle-checkin/data-access/camera-config.entity';
import type { Vec2 } from '../util/geometry.util';
import type { ZoneGrid } from '../util/grid.util';
import {
  DEFAULT_VEHICLE_LENGTH_CM,
  DEFAULT_VEHICLE_WIDTH_CM,
  DetectorMode,
  type MonitorRules,
} from '../util/parking-monitor.constants';
import { ParkingArea } from './parking-area.entity';

/**
 * Vùng giám sát: 1 ESP32-CAM gắn phía sau hàng đậu nhìn một khu chia lưới R×C ô ảo.
 * Toạ độ sàn (cm): x dọc hàng, y theo chiều sâu tính từ mép phía camera (đuôi xe).
 */
@Entity('parking_monitor_zones')
@Index('UQ_parking_monitor_zones_area_code', ['areaId', 'code'], {
  unique: true,
})
export class MonitorZone {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'area_id', type: 'uuid' })
  areaId!: string;

  @ManyToOne(() => ParkingArea, (area) => area.zones, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'area_id' })
  area?: ParkingArea;

  @Column({ name: 'code', type: 'varchar' })
  code!: string;

  get maVung(): string {
    return this.code;
  }
  set maVung(val: string) {
    this.code = val;
  }

  @Column({ name: 'name', type: 'varchar' })
  name!: string;

  get tenVung(): string {
    return this.name;
  }
  set tenVung(val: string) {
    this.name = val;
  }

  @Column({ name: 'camera_id', type: 'uuid', nullable: true, unique: true })
  cameraId!: string | null;

  @ManyToOne(() => CameraConfig, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'camera_id' })
  camera?: CameraConfig | null;

  // 4 góc chuẩn hoá 0..1: gần-trái, gần-phải, xa-phải, xa-trái
  @Column({ name: 'image_quad', type: 'jsonb', nullable: true })
  imageQuad!: Vec2[] | null;

  @Column({ name: 'length_cm', type: 'float', default: 600 })
  lengthCm!: number;

  @Column({ name: 'depth_cm', type: 'float', default: 200 })
  depthCm!: number;

  @Column({ name: 'grid', type: 'jsonb' })
  grid!: ZoneGrid;

  // Mô hình thu nhỏ thì nhập kích thước xe mô hình (cm thật của mô hình)
  @Column({
    name: 'vehicle_length_cm',
    type: 'float',
    default: DEFAULT_VEHICLE_LENGTH_CM,
  })
  vehicleLengthCm!: number;

  @Column({
    name: 'vehicle_width_cm',
    type: 'float',
    default: DEFAULT_VEHICLE_WIDTH_CM,
  })
  vehicleWidthCm!: number;

  @Column({ name: 'camera_foot_cm', type: 'jsonb', nullable: true })
  cameraFootCm!: Vec2 | null;

  @Column({ name: 'detector', type: 'varchar', default: DetectorMode.AUTO })
  detector!: DetectorMode;

  // Hệ số hiệu chỉnh góc đo được từ thực nghiệm (scripts/evaluate_parking.py)
  @Column({ name: 'angle_gain', type: 'float', default: 1 })
  angleGain!: number;

  @Column({ name: 'rules', type: 'jsonb', nullable: true })
  rules!: Partial<MonitorRules> | null;

  // Ảnh lúc vùng trống (data URI): nền để trừ nền + mốc so camera xê dịch. Nặng nên không select mặc định
  @Column({
    name: 'reference_image',
    type: 'text',
    nullable: true,
    select: false,
  })
  referenceImage?: string | null;

  @Column({
    name: 'reference_captured_at',
    type: 'timestamptz',
    nullable: true,
  })
  referenceCapturedAt!: Date | null;

  @Column({ name: 'calibrated_at', type: 'timestamptz', nullable: true })
  calibratedAt!: Date | null;

  // Lần kiểm tra xê dịch gần nhất đề xuất 4 góc mới - admin bấm áp dụng
  @Column({ name: 'drift_suggested_quad', type: 'jsonb', nullable: true })
  driftSuggestedQuad!: Vec2[] | null;

  @Column({ name: 'drift_shift_px', type: 'float', nullable: true })
  driftShiftPx!: number | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
