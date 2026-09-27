import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  DEFAULT_ADMIN_LIMIT,
  DEFAULT_ADMIN_PAGE,
  ISO_DATE_PATTERN,
  MAX_ADMIN_LIMIT,
} from '../util/admin.constants';

export class AdminPageQueryDto {
  @ApiPropertyOptional({ default: DEFAULT_ADMIN_PAGE, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = DEFAULT_ADMIN_PAGE;

  @ApiPropertyOptional({
    default: DEFAULT_ADMIN_LIMIT,
    minimum: 1,
    maximum: MAX_ADMIN_LIMIT,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_ADMIN_LIMIT)
  limit: number = DEFAULT_ADMIN_LIMIT;

  @ApiPropertyOptional({ description: 'Từ khóa tìm kiếm' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

/** Phân trang + khoảng ngày theo giờ VN (YYYY-MM-DD, tính cả 2 đầu) */
export class AdminDateRangeQueryDto extends AdminPageQueryDto {
  @ApiPropertyOptional({ example: '2026-09-01' })
  @IsOptional()
  @Matches(ISO_DATE_PATTERN)
  from?: string;

  @ApiPropertyOptional({ example: '2026-09-30' })
  @IsOptional()
  @Matches(ISO_DATE_PATTERN)
  to?: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}
