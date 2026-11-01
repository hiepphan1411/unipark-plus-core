import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  DEFAULT_MAX_CONSECUTIVE_DAYS,
  DEFAULT_MAX_HOURS_PER_WEEK,
  DEFAULT_MIN_REST_HOURS,
  ISO_DATE_PATTERN,
  MAX_AUTO_SCHEDULE_SLOTS,
  MAX_AUTO_SCHEDULE_TEMPLATES,
  MAX_GUARDS_PER_TEMPLATE,
  TIME_PATTERN,
} from '../util/admin.constants';

export class ShiftTemplateDto {
  @ApiProperty({ example: 'Sáng' })
  @IsString()
  @MaxLength(30)
  label!: string;

  @ApiProperty({ example: '06:00' })
  @Matches(TIME_PATTERN)
  startTime!: string;

  @ApiProperty({
    example: '14:00',
    description: 'Nhỏ hơn giờ bắt đầu = ca qua đêm',
  })
  @Matches(TIME_PATTERN)
  endTime!: string;

  @ApiProperty({ example: 1, description: 'Số bảo vệ cần có mặt trong ca' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_GUARDS_PER_TEMPLATE)
  required!: number;

  @ApiPropertyOptional({ example: 'Cổng A' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  location?: string;
}

export class GuardLeaveDto {
  @ApiProperty({ example: 14 })
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  guardId!: number;

  @ApiProperty({ example: '2026-11-04' })
  @Matches(ISO_DATE_PATTERN)
  date!: string;
}

export class AutoSchedulePreviewDto {
  @ApiProperty({ example: '2026-11-02' })
  @Matches(ISO_DATE_PATTERN)
  from!: string;

  @ApiProperty({ example: '2026-11-08' })
  @Matches(ISO_DATE_PATTERN)
  to!: string;

  @ApiProperty({ type: [ShiftTemplateDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_AUTO_SCHEDULE_TEMPLATES)
  @ValidateNested({ each: true })
  @Type(() => ShiftTemplateDto)
  templates!: ShiftTemplateDto[];

  @ApiPropertyOptional({
    type: [Number],
    description: 'Bảo vệ tham gia, bỏ trống = mọi bảo vệ đang hoạt động',
  })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  guardIds?: number[];

  @ApiPropertyOptional({
    type: [GuardLeaveDto],
    description: 'Ngày nghỉ đăng ký',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GuardLeaveDto)
  leaves?: GuardLeaveDto[];

  @ApiPropertyOptional({ default: DEFAULT_MIN_REST_HOURS })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(24)
  minRestHours?: number;

  @ApiPropertyOptional({ default: DEFAULT_MAX_HOURS_PER_WEEK })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(8)
  @Max(84)
  maxHoursPerWeek?: number;

  @ApiPropertyOptional({ default: DEFAULT_MAX_CONSECUTIVE_DAYS })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(14)
  maxConsecutiveDays?: number;

  @ApiPropertyOptional({
    description:
      'true = bỏ các ca thường chưa bắt đầu trong kỳ rồi xếp lại, ca đột xuất giữ nguyên',
  })
  @IsOptional()
  @IsBoolean()
  replaceExisting?: boolean;

  @ApiPropertyOptional({
    description:
      'true = thiếu người vẫn phủ hết lịch: bỏ trần giờ tuần và số ngày liên tiếp, giờ nghỉ hạ tối đa còn 8 giờ, ca chia đều cho số bảo vệ hiện có',
  })
  @IsOptional()
  @IsBoolean()
  fairShare?: boolean;

  @ApiPropertyOptional({
    description:
      'Cùng dữ liệu + cùng seed cho cùng kết quả; bỏ trống = seed ngẫu nhiên',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  seed?: number;
}

export class AutoShiftProposalDto {
  @ApiProperty({ example: 14 })
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  guardId!: number;

  @ApiProperty({ example: '2026-11-02' })
  @Matches(ISO_DATE_PATTERN)
  date!: string;

  @ApiProperty({ example: '06:00' })
  @Matches(TIME_PATTERN)
  startTime!: string;

  @ApiProperty({ example: '14:00' })
  @Matches(TIME_PATTERN)
  endTime!: string;

  @ApiProperty({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  location!: string | null;

  @ApiProperty({ example: 'Sáng' })
  @IsString()
  @MaxLength(30)
  label!: string;
}

export class AutoScheduleApplyDto {
  @ApiProperty({ example: '2026-11-02' })
  @Matches(ISO_DATE_PATTERN)
  from!: string;

  @ApiProperty({ example: '2026-11-08' })
  @Matches(ISO_DATE_PATTERN)
  to!: string;

  @ApiProperty({ type: [AutoShiftProposalDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_AUTO_SCHEDULE_SLOTS)
  @ValidateNested({ each: true })
  @Type(() => AutoShiftProposalDto)
  shifts!: AutoShiftProposalDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  replaceExisting?: boolean;
}

export class AutoKeptShiftDto {
  @ApiProperty() guardId!: number;
  @ApiProperty({ example: '2026-11-02' }) date!: string;
  @ApiProperty({ example: '06:00' }) startTime!: string;
  @ApiProperty({ example: '14:00' }) endTime!: string;
}

export class AutoUnfilledShiftDto {
  @ApiProperty({ example: '2026-11-02' }) date!: string;
  @ApiProperty({ example: 'Đêm' }) label!: string;
  @ApiProperty({ example: '22:00' }) startTime!: string;
  @ApiProperty({ example: '06:00' }) endTime!: string;
  @ApiProperty({ type: String, nullable: true }) location!: string | null;
  @ApiProperty({ description: 'Số vị trí chưa có người' }) missing!: number;
}

export class AutoGuardLoadDto {
  @ApiProperty() guard!: { id: number; fullName: string | null; email: string };
  @ApiProperty({ description: 'Số ca trong kỳ, gồm cả ca giữ lại' })
  shifts!: number;
  @ApiProperty() hours!: number;
  @ApiProperty({ description: 'Chỉ tiêu theo số ngày làm được' })
  targetHours!: number;
  @ApiProperty() nights!: number;
  @ApiProperty() weekends!: number;
}

export class AutoScheduleScoreDto {
  @ApiProperty({
    description: 'Điểm phạt của hàm mục tiêu, càng thấp càng tốt',
  })
  cost!: number;
  @ApiProperty() unfilled!: number;
  @ApiProperty({ description: 'Chênh lệch giờ trực cao nhất - thấp nhất' })
  hoursSpread!: number;
  @ApiProperty() nightSpread!: number;
  @ApiProperty() weekendSpread!: number;
}

export class AutoScheduleResultDto {
  @ApiProperty() from!: string;
  @ApiProperty() to!: string;
  @ApiProperty({ type: [AutoShiftProposalDto] })
  proposals!: AutoShiftProposalDto[];
  @ApiProperty({
    type: [AutoKeptShiftDto],
    description: 'Ca có sẵn được giữ trong kỳ',
  })
  kept!: AutoKeptShiftDto[];
  @ApiProperty({ type: [AutoUnfilledShiftDto] })
  unfilled!: AutoUnfilledShiftDto[];
  @ApiProperty({ type: [AutoGuardLoadDto] }) guards!: AutoGuardLoadDto[];
  @ApiProperty({ description: 'Số vị trí cần xếp trong lần chạy này' })
  totalSlots!: number;
  @ApiProperty() filledSlots!: number;
  @ApiProperty({ description: 'Số ca thường sẽ bị thay khi áp dụng' })
  replacedCount!: number;
  @ApiProperty({
    description: 'Ước tính số bảo vệ tối thiểu để không thiếu người',
  })
  requiredGuards!: number;
  @ApiProperty({
    type: AutoScheduleScoreDto,
    description: 'Bản xếp tham lam, chưa tối ưu',
  })
  baseline!: AutoScheduleScoreDto;
  @ApiProperty({ type: AutoScheduleScoreDto }) optimized!: AutoScheduleScoreDto;
  @ApiProperty({ description: '% điểm phạt giảm so với bản tham lam' })
  improvementPercent!: number;
  @ApiProperty() iterations!: number;
  @ApiProperty() durationMs!: number;
  @ApiProperty() seed!: number;
}

export class AutoScheduleApplyResultDto {
  @ApiProperty() created!: number;
  @ApiProperty() removed!: number;
}
