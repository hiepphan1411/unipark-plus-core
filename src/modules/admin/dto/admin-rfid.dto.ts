import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';
import { AdminPageQueryDto } from './admin-common.dto';
import { RfidCardAction } from '../util/admin.constants';
import { RfidCardStatus } from '../../rfid-card/util/rfid-card.constants';

export const RFID_LIST_STATUS_FILTERS = [
  'active',
  'locked',
  'lost',
  'inactive',
] as const;
export type RfidListStatusFilter = (typeof RFID_LIST_STATUS_FILTERS)[number];

export class ListRfidCardsQueryDto extends AdminPageQueryDto {
  @ApiPropertyOptional({
    enum: RFID_LIST_STATUS_FILTERS,
    description:
      'active = đang dùng, locked = chủ thẻ tự khoá, lost = đã báo mất, inactive = mọi thẻ đã vô hiệu (thu hồi + báo mất)',
  })
  @IsOptional()
  @IsIn(RFID_LIST_STATUS_FILTERS)
  status?: RfidListStatusFilter;
}

export class AssignRfidCardDto {
  @ApiProperty({ example: 'A1B2C3D4' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  cardUid!: string;

  @ApiProperty({ example: 12 })
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  userId!: number;
}

export class RfidOwnerDto {
  @ApiProperty() id!: number;
  @ApiProperty({ type: String, nullable: true }) fullName!: string | null;
  @ApiProperty() email!: string;
  @ApiProperty({ type: String, nullable: true }) phoneNumber!: string | null;
}

export class RfidCardItemDto {
  @ApiProperty() cardUid!: string;
  @ApiProperty() isActive!: boolean;
  @ApiProperty({ enum: RfidCardStatus }) status!: RfidCardStatus;
  @ApiProperty({ type: Date, nullable: true }) lockedAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) lostAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) issuedAt!: Date | null;
  @ApiProperty({ type: RfidOwnerDto, nullable: true })
  owner!: RfidOwnerDto | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty() updatedAt!: Date;
}

// Cùng dạng với web model RfidCardLookupResponseDto
export class RfidCardLookupDto {
  @ApiProperty() cardUid!: string;
  @ApiProperty() exists!: boolean;
  @ApiProperty() isActive!: boolean;
  @ApiProperty({
    type: RfidOwnerDto,
    nullable: true,
    description: 'null = thẻ đang tự do, gán được ngay',
  })
  owner!: RfidOwnerDto | null;
}

export class RfidAssignResultDto {
  @ApiProperty() cardUid!: string;
  @ApiProperty() userId!: number;
  @ApiProperty() isActive!: boolean;
  @ApiProperty({ type: String, nullable: true }) assignedUserFullName!:
    string | null;
  @ApiProperty() assignedUserEmail!: string;
}

export class RfidHistoryItemDto {
  @ApiProperty() id!: string;
  @ApiProperty() cardUid!: string;
  @ApiProperty({ enum: RfidCardAction }) action!: RfidCardAction;
  @ApiProperty({ type: RfidOwnerDto, nullable: true })
  user!: RfidOwnerDto | null;
  @ApiProperty({ type: String, nullable: true }) actorName!: string | null;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
  @ApiProperty() createdAt!: Date;
}
