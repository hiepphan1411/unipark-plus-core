import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsInt,
  IsOptional,
  IsPositive,
  Max,
  Min,
} from 'class-validator';
import {
  ComplaintSource,
  ComplaintStatus,
  DEFAULT_REPUTATION_LIMIT,
  DEFAULT_REPUTATION_PAGE,
  MAX_REPUTATION_LIMIT,
  ReputationEventType,
} from '../util/reputation.constants';

export class PaginationQueryDto {
  @ApiPropertyOptional({ default: DEFAULT_REPUTATION_PAGE, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = DEFAULT_REPUTATION_PAGE;

  @ApiPropertyOptional({
    default: DEFAULT_REPUTATION_LIMIT,
    minimum: 1,
    maximum: MAX_REPUTATION_LIMIT,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_REPUTATION_LIMIT)
  limit: number = DEFAULT_REPUTATION_LIMIT;
}

export class ListComplaintsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: ComplaintStatus,
    default: ComplaintStatus.PENDING,
  })
  @IsOptional()
  @IsEnum(ComplaintStatus)
  trangThai: ComplaintStatus = ComplaintStatus.PENDING;

  @ApiPropertyOptional({ enum: ComplaintSource })
  @IsOptional()
  @IsEnum(ComplaintSource)
  nguon?: ComplaintSource;
}

export class ListReputationEventsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  userId?: number;

  @ApiPropertyOptional({ enum: ReputationEventType })
  @IsOptional()
  @IsEnum(ReputationEventType)
  loaiSuKien?: ReputationEventType;

  @ApiPropertyOptional({ example: '2026-09-01T00:00:00+07:00' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  tuNgay?: Date;

  @ApiPropertyOptional({ example: '2026-09-30T23:59:59+07:00' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  denNgay?: Date;
}
