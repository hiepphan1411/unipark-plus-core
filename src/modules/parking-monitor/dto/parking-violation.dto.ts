import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  ParkingViolationStatus,
  ReviewAction,
  ViolationReason,
} from '../util/parking-monitor.constants';

export class ViolationQueryDto {
  @ApiPropertyOptional({ enum: ParkingViolationStatus })
  @IsOptional()
  @IsEnum(ParkingViolationStatus)
  status?: ParkingViolationStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  zoneId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  areaId?: string;

  @ApiPropertyOptional({ type: Date })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @ApiPropertyOptional({ type: Date })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}

export class StatsQueryDto {
  @ApiPropertyOptional({ type: Date, description: 'Mặc định 7 ngày gần nhất' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @ApiPropertyOptional({ type: Date })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;
}

export class ReviewViolationDto {
  @ApiProperty({ enum: ReviewAction })
  @IsEnum(ReviewAction)
  action!: ReviewAction;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Phiên gửi xe của chủ xe (chọn từ ứng viên)',
  })
  @ValidateIf(
    (o: ReviewViolationDto) =>
      o.action === ReviewAction.ASSIGN && o.userId === undefined,
  )
  @IsUUID()
  sessionId?: string;

  @ApiPropertyOptional({
    description: 'Hoặc chọn thẳng người dùng nếu xe không có phiên gửi',
  })
  @ValidateIf(
    (o: ReviewViolationDto) =>
      o.action === ReviewAction.ASSIGN && o.sessionId === undefined,
  )
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  userId?: number;

  @ApiPropertyOptional({ example: 'Xe của khách, đã nhắc tại chỗ' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ViolationMeasurementDto {
  @ApiProperty() dTheta!: number;
  @ApiProperty() signedDev!: number;
  @ApiProperty() lateral!: number;
  @ApiProperty() outside!: number;
  @ApiProperty() neighbor!: number;
  @ApiProperty() aisle!: number;
  @ApiProperty() noParking!: boolean;
  @ApiProperty() pdi!: number;
  @ApiProperty() headingDeg!: number;
}

export class IdentifyCandidateDto {
  @ApiProperty() sessionId!: string;
  @ApiProperty() vehicleId!: number;
  @ApiProperty({ type: Number, nullable: true }) userId!: number | null;
  @ApiProperty() plate!: string;
  @ApiProperty() entryTime!: Date;
  @ApiProperty() score!: number;
  @ApiProperty() ocrScore!: number;
  @ApiProperty() timeScore!: number;
}

export class ParkingViolationDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ParkingViolationStatus })
  status!: ParkingViolationStatus;
  @ApiProperty({ enum: ViolationReason, nullable: true })
  reason!: ViolationReason | null;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Mô tả ngắn: "đậu lệch góc 27°"',
  })
  summary!: string | null;
  @ApiProperty({ type: Number, nullable: true }) level!: number | null;
  @ApiProperty() zoneId!: string;
  @ApiProperty() zoneName!: string;
  @ApiProperty() areaName!: string;
  @ApiProperty({ type: Number, nullable: true }) gridRow!: number | null;
  @ApiProperty({ type: Number, nullable: true }) gridCol!: number | null;
  @ApiProperty({ type: String, nullable: true, description: '"hàng 1, ô 4"' })
  cellLabel!: string | null;
  @ApiProperty({ type: String, nullable: true }) plateText!: string | null;
  @ApiProperty({ type: Number, nullable: true }) userId!: number | null;
  @ApiProperty({ type: String, nullable: true }) userName!: string | null;
  @ApiProperty({ type: Number, nullable: true }) identifyConfidence!:
    number | null;
  @ApiProperty() forced!: boolean;
  @ApiProperty({ type: ViolationMeasurementDto, nullable: true })
  detected!: ViolationMeasurementDto | null;
  @ApiProperty({ type: Number, nullable: true }) finalPdi!: number | null;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Số điểm sẽ/đã bị trừ',
  })
  points!: number | null;
  @ApiProperty() detectedAt!: Date;
  @ApiProperty({ type: Date, nullable: true }) deadlineAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) resolvedAt!: Date | null;
  @ApiProperty({ type: String, nullable: true }) reputationEventId!:
    string | null;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
}

export class ParkingViolationDetailDto extends ParkingViolationDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Ảnh lúc phát hiện (data URI)',
  })
  evidenceImage!: string | null;
  @ApiProperty({ type: String, nullable: true }) evidenceBirdseye!:
    string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Ảnh lúc hết ân hạn',
  })
  finalImage!: string | null;
  @ApiProperty({ type: String, nullable: true }) plateImage!: string | null;
  @ApiProperty({ type: [IdentifyCandidateDto] })
  candidates!: IdentifyCandidateDto[];
}

export class ParkingViolationListDto {
  @ApiProperty({ type: [ParkingViolationDto] }) items!: ParkingViolationDto[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
}

export class StatusCountDto {
  @ApiProperty({ enum: ParkingViolationStatus })
  status!: ParkingViolationStatus;
  @ApiProperty() count!: number;
}

export class HeatCellDto {
  @ApiProperty() zoneId!: string;
  @ApiProperty() zoneName!: string;
  @ApiProperty({ description: '0-23 giờ VN' }) hour!: number;
  @ApiProperty() count!: number;
}

export class ParkingStatsDto {
  @ApiProperty() from!: Date;
  @ApiProperty() to!: Date;
  @ApiProperty() total!: number;
  @ApiProperty({
    description: 'Tỉ lệ tự chỉnh lại trong thời gian ân hạn (0..1)',
  })
  selfResolvedRate!: number;
  @ApiProperty({ type: [StatusCountDto] }) byStatus!: StatusCountDto[];
  @ApiProperty({ type: [HeatCellDto] }) heatmap!: HeatCellDto[];
}

export class RecheckResultDto {
  @ApiProperty({ type: ParkingViolationDto }) violation!: ParkingViolationDto;
  @ApiProperty({ description: 'Xe hiện đã đúng vị trí chưa' })
  aligned!: boolean;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Góc lệch đo được lần này',
  })
  currentDTheta!: number | null;
  @ApiProperty({ type: String, nullable: true }) message!: string | null;
}
