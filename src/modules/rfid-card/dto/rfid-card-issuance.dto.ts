import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { AdminPageQueryDto } from '../../admin/dto/admin-common.dto';
import {
  RfidCardBatchStatus,
  RfidCardRequestStatus,
  RfidCardRequestType,
} from '../util/rfid-card.constants';
import { RFID_NOTE_MAX_LENGTH } from './my-rfid-card.dto';

export const MAX_BATCH_CAPACITY = 100_000;

export class CreateRfidCardBatchDto {
  @ApiProperty({ example: 'Đợt 1 - Học kỳ 1 2026-2027' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiProperty({ example: '2026-10-20T00:00:00+07:00' })
  @IsDateString()
  registrationStartAt!: string;

  @ApiProperty({ example: '2026-10-31T23:59:59+07:00' })
  @IsDateString()
  registrationEndAt!: string;

  @ApiPropertyOptional({
    minimum: 1,
    description: 'Bỏ trống = không giới hạn số suất',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_BATCH_CAPACITY)
  capacity?: number | null;

  @ApiPropertyOptional({
    example: 'Nhận thẻ tại phòng quản lý bãi xe, 8h-16h từ 05/11',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  pickupInfo?: string;
}

export class UpdateRfidCardBatchDto extends PartialType(
  CreateRfidCardBatchDto,
) {}

export class RfidCardBatchCountsDto {
  @ApiProperty() pending!: number;
  @ApiProperty() approved!: number;
  @ApiProperty() issued!: number;
  @ApiProperty() rejected!: number;
  @ApiProperty() cancelled!: number;
}

export class AdminRfidCardBatchDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty() registrationStartAt!: Date;
  @ApiProperty() registrationEndAt!: Date;
  @ApiProperty({ type: Number, nullable: true }) capacity!: number | null;
  @ApiProperty({ type: Number, nullable: true }) remaining!: number | null;
  @ApiProperty({ type: String, nullable: true }) pickupInfo!: string | null;
  @ApiProperty({ type: Date, nullable: true }) closedAt!: Date | null;
  @ApiProperty({ enum: RfidCardBatchStatus }) status!: RfidCardBatchStatus;
  @ApiProperty({ type: RfidCardBatchCountsDto })
  counts!: RfidCardBatchCountsDto;
  @ApiProperty() createdAt!: Date;
}

export class ListRfidCardRequestsQueryDto extends AdminPageQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  batchId?: string;

  @ApiPropertyOptional({ enum: RfidCardRequestStatus })
  @IsOptional()
  @IsEnum(RfidCardRequestStatus)
  status?: RfidCardRequestStatus;
}

export class RfidRequesterDto {
  @ApiProperty() id!: number;
  @ApiProperty({ type: String, nullable: true }) fullName!: string | null;
  @ApiProperty() email!: string;
  @ApiProperty({ type: String, nullable: true }) phoneNumber!: string | null;
  @ApiProperty({ type: String, nullable: true }) userIdNumber!: string | null;
  @ApiProperty() role!: string;
}

export class AdminRfidCardRequestDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: RfidCardRequestType }) type!: RfidCardRequestType;
  @ApiProperty({ enum: RfidCardRequestStatus }) status!: RfidCardRequestStatus;
  @ApiProperty({ type: RfidRequesterDto, nullable: true })
  user!: RfidRequesterDto | null;
  @ApiProperty() batchId!: string;
  @ApiProperty({ type: String, nullable: true }) batchName!: string | null;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({ type: String, nullable: true }) rejectReason!: string | null;
  @ApiProperty({ type: String, nullable: true }) cardUid!: string | null;
  @ApiProperty({ type: String, nullable: true }) replacedCardUid!:
    string | null;
  @ApiProperty({ type: String, nullable: true }) processedByName!:
    string | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty({ type: Date, nullable: true }) approvedAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) issuedAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) rejectedAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) cancelledAt!: Date | null;
}

export class RejectRfidCardRequestDto {
  @ApiProperty({ maxLength: RFID_NOTE_MAX_LENGTH })
  @IsString()
  @IsNotEmpty()
  @MaxLength(RFID_NOTE_MAX_LENGTH)
  reason!: string;
}

export class IssueRfidCardRequestDto {
  @ApiProperty({ example: 'A1B2C3D4', description: 'UID thẻ vừa in/quẹt' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  cardUid!: string;
}
