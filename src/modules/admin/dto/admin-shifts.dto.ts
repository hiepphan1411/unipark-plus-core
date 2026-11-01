import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  ISO_DATE_PATTERN,
  MAX_SHIFT_MOVES,
  ShiftKind,
  TIME_PATTERN,
} from '../util/admin.constants';

export class ListShiftsQueryDto {
  @ApiProperty({ example: '2026-09-28' })
  @Matches(ISO_DATE_PATTERN)
  from!: string;

  @ApiProperty({ example: '2026-10-04' })
  @Matches(ISO_DATE_PATTERN)
  to!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  guardId?: number;
}

export class CreateShiftDto {
  @ApiProperty({ example: 14 })
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  guardId!: number;

  @ApiProperty({ example: '2026-09-28' })
  @Matches(ISO_DATE_PATTERN)
  date!: string;

  @ApiProperty({ example: '06:00', description: 'HH:mm giờ VN' })
  @Matches(TIME_PATTERN)
  startTime!: string;

  @ApiProperty({
    example: '14:00',
    description: 'Nhỏ hơn giờ bắt đầu = ca qua đêm',
  })
  @Matches(TIME_PATTERN)
  endTime!: string;

  @ApiPropertyOptional({ example: 'Cổng A' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  location?: string;

  @ApiProperty({ enum: ShiftKind, description: 'EXTRA = ca đột xuất' })
  @IsEnum(ShiftKind)
  kind!: ShiftKind;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;

  @ApiPropertyOptional({
    example: '2026-10-31',
    description: 'Lặp lại cùng giờ mỗi tuần tới ngày này (tối đa 26 tuần)',
  })
  @IsOptional()
  @Matches(ISO_DATE_PATTERN)
  repeatWeeklyUntil?: string;
}

export class UpdateShiftDto extends PartialType(
  OmitType(CreateShiftDto, ['repeatWeeklyUntil'] as const),
) {}

export class ShiftMoveDto {
  @ApiProperty()
  @IsUUID()
  id!: string;

  @ApiProperty({ example: 14, description: 'Bảo vệ nhận ca' })
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  guardId!: number;

  @ApiProperty({ example: '2026-09-28' })
  @Matches(ISO_DATE_PATTERN)
  date!: string;
}

export class MoveShiftsDto {
  @ApiProperty({ type: [ShiftMoveDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_SHIFT_MOVES)
  @ValidateNested({ each: true })
  @Type(() => ShiftMoveDto)
  moves!: ShiftMoveDto[];
}

export class ShiftDto {
  @ApiProperty() id!: string;
  @ApiProperty() guard!: { id: number; fullName: string | null; email: string };
  @ApiProperty({ example: '2026-09-28' }) date!: string;
  @ApiProperty({ example: '06:00' }) startTime!: string;
  @ApiProperty({ example: '14:00' }) endTime!: string;
  @ApiProperty() overnight!: boolean;
  @ApiProperty({ type: String, nullable: true }) location!: string | null;
  @ApiProperty({ enum: ShiftKind }) kind!: ShiftKind;
  @ApiProperty({ type: String, nullable: true }) note!: string | null;
}

export class GuardShiftStatusDto {
  @ApiProperty({
    description: 'Đang trong ca, tính cả 30 phút trước giờ vào ca',
  })
  onDuty!: boolean;

  @ApiProperty({ type: ShiftDto, nullable: true })
  current!: ShiftDto | null;

  @ApiProperty({
    type: ShiftDto,
    nullable: true,
    description: 'Ca kế tiếp trong 30 ngày tới',
  })
  next!: ShiftDto | null;
}
