import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  DetectorMode,
  MAX_GRID_COLS,
  MAX_GRID_ROWS,
  type MonitorRules,
} from '../util/parking-monitor.constants';
import { MonitorRulesDto } from './monitor-rules.dto';

// ----------------------------------------------------------------- nhà xe

export class CreateParkingAreaDto {
  @ApiProperty({ example: 'NX-A' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  code!: string;

  @ApiProperty({ example: 'Nhà xe khu A' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({
    type: MonitorRulesDto,
    description: 'Ngưỡng mặc định cho mọi vùng của nhà xe',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => MonitorRulesDto)
  defaultRules?: MonitorRulesDto;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateParkingAreaDto extends PartialType(CreateParkingAreaDto) {}

export class ParkingAreaResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty({ type: MonitorRulesDto, nullable: true })
  defaultRules!: Partial<MonitorRules> | null;
  @ApiProperty() isActive!: boolean;
  @ApiProperty() zoneCount!: number;
  @ApiProperty() createdAt!: Date;
}

// ----------------------------------------------------------------- vùng giám sát

export class ZoneGridDto {
  @ApiProperty({ example: 2, minimum: 1, maximum: MAX_GRID_ROWS })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_GRID_ROWS)
  rows!: number;

  @ApiProperty({ example: 15, minimum: 1, maximum: MAX_GRID_COLS })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_GRID_COLS)
  cols!: number;

  @ApiPropertyOptional({
    example: 0,
    description: 'Khoảng trống (lối đi) giữa 2 hàng liền nhau, cm',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  rowGapCm?: number;

  @ApiPropertyOptional({
    example: [90, 90],
    description:
      'Hướng chuẩn của trục xe từng hàng (90 = vuông góc với hàng, 60 = xiên)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_GRID_ROWS)
  @IsNumber({}, { each: true })
  rowHeadingsDeg?: number[];

  @ApiPropertyOptional({
    example: [16],
    description: 'Chỉ số ô cấm đậu (row * cols + col)',
  })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  disabledCells?: number[];
}

export class CreateMonitorZoneDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  areaId!: string;

  @ApiProperty({ example: 'Z1' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  code!: string;

  @ApiProperty({ example: 'Dãy sát tường, 2 hàng x 15 ô' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Camera vai trò surveillance',
  })
  @IsOptional()
  @IsUUID()
  cameraId?: string;

  @ApiPropertyOptional({
    example: 1125,
    description: 'Chiều dài vùng dọc theo hàng (cm)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  lengthCm?: number;

  @ApiPropertyOptional({
    example: 400,
    description: 'Chiều sâu vùng tính từ mép phía camera (cm)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  depthCm?: number;

  @ApiPropertyOptional({ type: ZoneGridDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ZoneGridDto)
  grid?: ZoneGridDto;

  @ApiPropertyOptional({
    example: 190,
    description:
      'Chiều dài xe chuẩn (cm) - mô hình thu nhỏ nhập kích thước xe mô hình',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  vehicleLengthCm?: number;

  @ApiPropertyOptional({ example: 70 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  vehicleWidthCm?: number;

  @ApiPropertyOptional({
    example: [562, -300],
    description:
      'Chân camera trên sàn (cm, cùng hệ toạ độ vùng). Bỏ trống = giữa, lùi sau 1 lần chiều sâu',
  })
  @IsOptional()
  @IsArray()
  @IsNumber({}, { each: true })
  cameraFootCm?: [number, number] | null;

  @ApiPropertyOptional({ enum: DetectorMode, default: DetectorMode.AUTO })
  @IsOptional()
  @IsEnum(DetectorMode)
  detector?: DetectorMode;

  @ApiPropertyOptional({
    example: 1,
    description: 'Hệ số hiệu chỉnh góc (từ thực nghiệm)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.2)
  @Max(3)
  angleGain?: number;

  @ApiPropertyOptional({ type: MonitorRulesDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => MonitorRulesDto)
  rules?: MonitorRulesDto;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateMonitorZoneDto extends PartialType(CreateMonitorZoneDto) {}

export class CheckSegmentDto {
  @ApiProperty({ example: [0.1, 0.9] })
  @IsArray()
  @IsNumber({}, { each: true })
  a!: [number, number];

  @ApiProperty({ example: [0.9, 0.9] })
  @IsArray()
  @IsNumber({}, { each: true })
  b!: [number, number];

  @ApiProperty({ example: 1125 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.1)
  distanceCm!: number;
}

export class CalibrateZoneDto {
  @ApiProperty({
    example: [
      [0.08, 0.92],
      [0.92, 0.92],
      [0.75, 0.25],
      [0.25, 0.25],
    ],
    description:
      '4 góc chuẩn hoá 0..1: gần-trái, gần-phải, xa-phải, xa-trái (gần = phía camera)',
  })
  @IsArray()
  imageQuad!: [number, number][];

  @ApiProperty({ example: 1125 })
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  lengthCm!: number;

  @ApiProperty({ example: 400 })
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  depthCm!: number;

  @ApiProperty({ type: ZoneGridDto })
  @ValidateNested()
  @Type(() => ZoneGridDto)
  grid!: ZoneGridDto;

  @ApiPropertyOptional({
    type: [CheckSegmentDto],
    description: 'Đoạn có độ dài thật đã biết để đo sai số',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => CheckSegmentDto)
  checkSegments?: CheckSegmentDto[];
}

export class CalibrationCheckDto {
  @ApiProperty() distanceCm!: number;
  @ApiProperty() measuredCm!: number;
  @ApiProperty() errorCm!: number;
}

export class CalibrationPreviewDto {
  @ApiProperty({
    description: 'Ảnh camera có vẽ khung vùng + lưới ô (data URI)',
  })
  overlayImage!: string;
  @ApiProperty({ description: 'Ảnh đã nắn nhìn từ trên xuống (data URI)' })
  birdseyeImage!: string;
  @ApiProperty({ type: [CalibrationCheckDto] }) checks!: CalibrationCheckDto[];
  @ApiProperty({ type: Number, nullable: true }) maxErrorCm!: number | null;
  @ApiProperty({
    type: 'array',
    items: { type: 'array', items: { type: 'number' } },
    description: 'Ma trận H 3x3 (theo kích thước ảnh vừa chụp)',
  })
  homography!: number[][];
}

export class GridCellDto {
  @ApiProperty() index!: number;
  @ApiProperty() row!: number;
  @ApiProperty() col!: number;
  @ApiProperty({
    type: 'array',
    items: { type: 'array', items: { type: 'number' } },
  })
  polygon!: [number, number][];
  @ApiProperty() headingDeg!: number;
  @ApiProperty() disabled!: boolean;
}

export class MonitorZoneResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() areaId!: string;
  @ApiProperty() areaName!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) cameraId!: string | null;
  @ApiProperty({ type: String, nullable: true }) cameraCode!: string | null;
  @ApiProperty({
    type: 'array',
    items: { type: 'array', items: { type: 'number' } },
    nullable: true,
  })
  imageQuad!: [number, number][] | null;
  @ApiProperty() lengthCm!: number;
  @ApiProperty() depthCm!: number;
  @ApiProperty({ type: ZoneGridDto }) grid!: ZoneGridDto;
  @ApiProperty({ type: [GridCellDto] }) cells!: GridCellDto[];
  @ApiProperty() vehicleLengthCm!: number;
  @ApiProperty() vehicleWidthCm!: number;
  @ApiProperty({ type: [Number], nullable: true }) cameraFootCm!:
    [number, number] | null;
  @ApiProperty({ enum: DetectorMode }) detector!: DetectorMode;
  @ApiProperty() angleGain!: number;
  @ApiProperty({
    type: MonitorRulesDto,
    nullable: true,
    description: 'Ngưỡng ghi đè riêng của vùng',
  })
  rules!: Partial<MonitorRules> | null;
  @ApiProperty({
    type: MonitorRulesDto,
    description: 'Ngưỡng đang áp dụng (mặc định ⊕ nhà xe ⊕ vùng)',
  })
  effectiveRules!: MonitorRules;
  @ApiProperty() hasReferenceImage!: boolean;
  @ApiProperty({ type: Date, nullable: true })
  referenceCapturedAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) calibratedAt!: Date | null;
  @ApiProperty({ type: Number, nullable: true }) driftShiftPx!: number | null;
  @ApiProperty() hasDriftSuggestion!: boolean;
  @ApiProperty() isActive!: boolean;
}
