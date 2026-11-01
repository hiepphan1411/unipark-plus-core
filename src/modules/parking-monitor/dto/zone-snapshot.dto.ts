import { ApiProperty } from '@nestjs/swagger';
import { CellState, TrackState } from '../util/parking-monitor.constants';

export class SnapshotCellDto {
  @ApiProperty() index!: number;
  @ApiProperty() row!: number;
  @ApiProperty() col!: number;
  @ApiProperty({ enum: CellState }) state!: CellState;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Góc lệch (°) của xe trong ô',
  })
  dTheta!: number | null;
  @ApiProperty({ type: String, nullable: true }) violationId!: string | null;
}

export class SnapshotVehicleDto {
  @ApiProperty() trackId!: string;
  @ApiProperty({ type: Number, nullable: true }) cellIndex!: number | null;
  @ApiProperty({ enum: TrackState }) state!: TrackState;
  @ApiProperty({
    type: 'array',
    items: { type: 'array', items: { type: 'number' } },
    description: 'Vết xe trên sàn (cm)',
  })
  footprint!: [number, number][];
  @ApiProperty() headingDeg!: number;
  @ApiProperty({ type: Number, nullable: true }) dTheta!: number | null;
  @ApiProperty() pdi!: number;
  @ApiProperty() level!: number;
  @ApiProperty() reliable!: boolean;
  @ApiProperty({ description: 'Đã đứng yên bao nhiêu giây' })
  stationarySeconds!: number;
  @ApiProperty({ type: String, nullable: true }) violationId!: string | null;
}

export class ZoneAlertDto {
  @ApiProperty({ enum: ['DRIFT', 'MISALIGNED', 'CAMERA_OFFLINE', 'AI_ERROR'] })
  type!: 'DRIFT' | 'MISALIGNED' | 'CAMERA_OFFLINE' | 'AI_ERROR';
  @ApiProperty() message!: string;
}

export class ZoneSnapshotDto {
  @ApiProperty() zoneId!: string;
  @ApiProperty() zoneCode!: string;
  @ApiProperty() zoneName!: string;
  @ApiProperty() areaId!: string;
  @ApiProperty() areaName!: string;
  @ApiProperty() analyzedAt!: string;
  @ApiProperty({ enum: ['yolo', 'background', 'none'] }) detector!: string;
  @ApiProperty() brightness!: number;
  @ApiProperty() processingMs!: number;
  @ApiProperty() cameraOnline!: boolean;
  @ApiProperty() paused!: boolean;
  @ApiProperty() lengthCm!: number;
  @ApiProperty() depthCm!: number;
  @ApiProperty() rows!: number;
  @ApiProperty() cols!: number;
  @ApiProperty({ type: [SnapshotCellDto] }) cells!: SnapshotCellDto[];
  @ApiProperty({ type: [SnapshotVehicleDto] }) vehicles!: SnapshotVehicleDto[];
  @ApiProperty({ type: [ZoneAlertDto] }) alerts!: ZoneAlertDto[];
  @ApiProperty({ description: 'Số chỗ trống (ô không cấm, không có xe)' })
  freeCells!: number;
  @ApiProperty({ description: 'Ô bị chiếm thêm do xe đậu lệch/lấn ô' })
  lostCells!: number;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Ảnh camera có vẽ kết quả (data URI)',
  })
  overlayImage!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Ảnh nhìn từ trên xuống (data URI)',
  })
  birdseyeImage!: string | null;
}
