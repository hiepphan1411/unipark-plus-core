import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import {
  RfidCardBatchStatus,
  RfidCardRequestStatus,
  RfidCardRequestType,
  RfidCardStatus,
  RfidRegisterBlockReason,
} from '../util/rfid-card.constants';

export const RFID_NOTE_MAX_LENGTH = 300;

export class MyRfidCardDto {
  @ApiProperty() id!: string;
  @ApiProperty({
    example: 'C3D4',
    description: '4 ký tự cuối UID - app không nhận UID đầy đủ',
  })
  last4!: string;
  @ApiProperty({ enum: RfidCardStatus }) status!: RfidCardStatus;
  @ApiProperty() issuedAt!: Date;
  @ApiProperty({ type: Date, nullable: true }) lockedAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) lostAt!: Date | null;
}

export class RfidCardBatchSummaryDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty() registrationStartAt!: Date;
  @ApiProperty() registrationEndAt!: Date;
  @ApiProperty({ type: String, nullable: true }) pickupInfo!: string | null;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'null = không giới hạn',
  })
  capacity!: number | null;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'null = không giới hạn',
  })
  remaining!: number | null;
  @ApiProperty({ enum: RfidCardBatchStatus }) status!: RfidCardBatchStatus;
}

export class MyRfidCardRequestBatchDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) pickupInfo!: string | null;
}

export class MyRfidCardRequestDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: RfidCardRequestType }) type!: RfidCardRequestType;
  @ApiProperty({ enum: RfidCardRequestStatus }) status!: RfidCardRequestStatus;
  @ApiProperty({ type: MyRfidCardRequestBatchDto })
  batch!: MyRfidCardRequestBatchDto;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty({ type: String, nullable: true }) rejectReason!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    description: '4 ký tự cuối thẻ đã cấp',
  })
  cardLast4!: string | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty({ type: Date, nullable: true }) approvedAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) issuedAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) rejectedAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) cancelledAt!: Date | null;
}

export class MyRfidCardOverviewDto {
  @ApiProperty({ type: String, nullable: true, description: 'Tên in trên thẻ' })
  holderName!: string | null;
  @ApiProperty({ type: [MyRfidCardDto] }) cards!: MyRfidCardDto[];
  @ApiProperty({
    type: MyRfidCardRequestDto,
    nullable: true,
    description: 'Yêu cầu đang chờ duyệt/chờ nhận thẻ',
  })
  openRequest!: MyRfidCardRequestDto | null;
  @ApiProperty({ type: [MyRfidCardRequestDto], description: 'Mới nhất trước' })
  requests!: MyRfidCardRequestDto[];
  @ApiProperty({
    type: [RfidCardBatchSummaryDto],
    description: 'Đợt đang mở và sắp mở',
  })
  batches!: RfidCardBatchSummaryDto[];
  @ApiProperty() canRegister!: boolean;
  @ApiProperty({ enum: RfidRegisterBlockReason, nullable: true })
  registerBlockedReason!: RfidRegisterBlockReason | null;
}

export class RegisterRfidCardDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  batchId!: string;

  @ApiPropertyOptional({ maxLength: RFID_NOTE_MAX_LENGTH })
  @IsOptional()
  @IsString()
  @MaxLength(RFID_NOTE_MAX_LENGTH)
  note?: string;
}

export class ReportLostRfidCardDto {
  @ApiPropertyOptional({
    maxLength: RFID_NOTE_MAX_LENGTH,
    description: 'Mất ở đâu, lúc nào - giúp bảo vệ trả lại nếu có người nhặt',
  })
  @IsOptional()
  @IsString()
  @MaxLength(RFID_NOTE_MAX_LENGTH)
  note?: string;
}
