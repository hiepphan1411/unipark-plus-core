import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  LOST_REPORT_RESOLUTION_MIN_LENGTH,
  LostReportSessionState,
  LostVehicleEventAction,
  LostVehicleReportStatus,
} from '../util/lost-vehicle.constants';
import { GateAuditLogDto } from './gate-audit.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const PHONE_PATTERN = /^[0-9+ ]{9,15}$/;

export class CreateMyLostVehicleReportDto {
  @ApiProperty({
    example: 12,
    description: 'Xe của chính người báo (GET /vehicle-checkin/vehicles).',
  })
  @Type(() => Number)
  @IsInt()
  vehicleId!: number;

  @ApiProperty({
    example: 'Gửi xe lúc 7h ở dãy B, 11h ra lấy không thấy xe ở chỗ cũ.',
    description: 'Gửi lúc nào, để ở đâu, phát hiện mất lúc nào.',
  })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  description!: string;

  @ApiPropertyOptional({
    example: '0901234567',
    description: 'Số để bảo vệ gọi lại.',
  })
  @IsOptional()
  @Transform(trim)
  @Matches(PHONE_PATTERN, { message: 'Số điện thoại không hợp lệ' })
  contactPhone?: string;
}

/** Bảo vệ lập hộ ở chốt - khách vãng lai không có app, hoặc chủ xe báo trực tiếp. */
export class CreateStaffLostVehicleReportDto {
  @ApiProperty({ example: '59X1-123.45' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  plate!: string;

  @ApiProperty({ example: 'Nguyễn Văn A' })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  reporterName!: string;

  @ApiProperty({ example: '0901234567' })
  @Transform(trim)
  @Matches(PHONE_PATTERN, { message: 'Số điện thoại không hợp lệ' })
  reporterPhone!: string;

  @ApiProperty({ example: 'Khách vãng lai, gửi lúc 8h, đã đối chiếu CCCD.' })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  description!: string;
}

export class LostVehicleNoteDto {
  @ApiProperty({
    example: 'Đã xem camera dãy B 7h-11h, xe vẫn ở chỗ cũ lúc 10h30.',
  })
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  note!: string;
}

export enum LostVehicleResolveOutcome {
  FOUND = 'FOUND',
  CONFIRMED_LOST = 'CONFIRMED_LOST',
}

export class ResolveLostVehicleReportDto {
  @ApiProperty({
    enum: LostVehicleResolveOutcome,
    description:
      'FOUND: bảo vệ, admin. CONFIRMED_LOST: chỉ admin (kéo theo thủ tục bồi thường).',
  })
  @IsEnum(LostVehicleResolveOutcome)
  outcome!: LostVehicleResolveOutcome;

  @ApiProperty({
    example:
      'Xe ở dãy C do người nhà dời chỗ, chủ xe đã xác nhận qua điện thoại.',
  })
  @Transform(trim)
  @IsString()
  @MinLength(LOST_REPORT_RESOLUTION_MIN_LENGTH)
  @MaxLength(1000)
  resolution!: string;
}

export class LostVehicleReportQueryDto {
  @ApiPropertyOptional({ enum: LostVehicleReportStatus })
  @IsOptional()
  @IsEnum(LostVehicleReportStatus)
  status?: LostVehicleReportStatus;
}

export class LostVehicleEventDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: LostVehicleEventAction })
  action!: LostVehicleEventAction;
  @ApiProperty({ example: 'Bảo vệ nhận xử lý' }) actionLabel!: string;
  @ApiPropertyOptional({
    nullable: true,
    description: 'null = hệ thống tự ghi',
  })
  actorName!: string | null;
  @ApiPropertyOptional({ nullable: true }) note!: string | null;
  @ApiProperty() createdAt!: string;
}

export class LostVehicleSessionDto {
  @ApiProperty() id!: string;
  @ApiProperty() status!: string;
  @ApiProperty() entryPlate!: string;
  @ApiPropertyOptional({ nullable: true }) exitPlate!: string | null;
  @ApiProperty() entryTime!: string;
  @ApiPropertyOptional({ nullable: true }) exitTime!: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'Xe vào bằng gì' })
  entryMethod!: string | null;
  @ApiPropertyOptional({
    nullable: true,
    description: 'Xe ra bằng gì (thẻ, điện thoại, bảo vệ...)',
  })
  exitMethod!: string | null;
}

export class LostVehicleSessionEvidenceDto extends LostVehicleSessionDto {
  @ApiPropertyOptional({ nullable: true }) entryImage!: string | null;
  @ApiPropertyOptional({ nullable: true }) exitImage!: string | null;
  @ApiProperty({ type: GateAuditLogDto, isArray: true })
  gateOverrides!: GateAuditLogDto[];
}

export class LostVehicleReportDto {
  @ApiProperty() id!: string;
  @ApiProperty({ example: 'BM-0007' }) code!: string;
  @ApiProperty() plate!: string;
  @ApiProperty({ enum: LostVehicleReportStatus })
  status!: LostVehicleReportStatus;
  @ApiProperty({ example: 'Đang xác minh' }) statusLabel!: string;
  @ApiProperty({ enum: LostReportSessionState })
  sessionState!: LostReportSessionState;
  @ApiProperty() sessionStateLabel!: string;
  @ApiProperty({ description: 'true = lượt ra của xe đang bị chặn' })
  holdActive!: boolean;
  @ApiProperty() description!: string;
  @ApiPropertyOptional({ nullable: true }) reporterName!: string | null;
  @ApiPropertyOptional({ nullable: true }) reporterPhone!: string | null;
  @ApiProperty({ description: 'false = bảo vệ lập hộ ở chốt' })
  reportedViaApp!: boolean;
  @ApiPropertyOptional({ nullable: true }) assignedName!: string | null;
  @ApiPropertyOptional({ nullable: true }) resolution!: string | null;
  @ApiPropertyOptional({ nullable: true }) resolvedAt!: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
  @ApiPropertyOptional({ type: LostVehicleSessionDto, nullable: true })
  session!: LostVehicleSessionDto | null;
  @ApiProperty({ type: LostVehicleEventDto, isArray: true })
  events!: LostVehicleEventDto[];
}

export class LostVehicleOwnerInfoDto {
  @ApiProperty() id!: number;
  @ApiPropertyOptional({ nullable: true }) fullName!: string | null;
  @ApiProperty() email!: string;
  @ApiPropertyOptional({ nullable: true }) phoneNumber!: string | null;
}

/** Bản cho bảo vệ: thêm ảnh, nhật ký can thiệp, chủ xe và các lượt gần đây của xe. */
export class LostVehicleReportDetailDto extends LostVehicleReportDto {
  @ApiPropertyOptional({ type: LostVehicleOwnerInfoDto, nullable: true })
  owner!: LostVehicleOwnerInfoDto | null;
  @ApiPropertyOptional({ type: LostVehicleSessionEvidenceDto, nullable: true })
  evidence!: LostVehicleSessionEvidenceDto | null;
  @ApiProperty({ type: LostVehicleSessionDto, isArray: true })
  recentSessions!: LostVehicleSessionDto[];
}

export class LostVehicleOpenCountDto {
  @ApiProperty({ example: 2 }) open!: number;
}
