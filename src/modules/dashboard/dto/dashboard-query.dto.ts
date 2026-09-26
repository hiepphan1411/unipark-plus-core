import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsOptional, Matches } from 'class-validator';
import {
  DASHBOARD_RANGE_OPTIONS,
  DEFAULT_DASHBOARD_RANGE,
  ISO_DATE_PATTERN,
  type DashboardRangeDays,
} from '../util/dashboard.constants';

export class DashboardQueryDto {
  @ApiPropertyOptional({
    enum: DASHBOARD_RANGE_OPTIONS,
    default: DEFAULT_DASHBOARD_RANGE,
    description:
      'Số ngày gần nhất tính cả hôm nay (giờ VN) - bỏ qua khi có from/to',
  })
  @IsOptional()
  @Type(() => Number)
  @IsIn(DASHBOARD_RANGE_OPTIONS)
  days: DashboardRangeDays = DEFAULT_DASHBOARD_RANGE;

  @ApiPropertyOptional({
    example: '2026-09-01',
    description: 'Khoảng tùy chỉnh - ngày bắt đầu (giờ VN)',
  })
  @IsOptional()
  @Matches(ISO_DATE_PATTERN)
  from?: string;

  @ApiPropertyOptional({
    example: '2026-09-27',
    description: 'Khoảng tùy chỉnh - ngày kết thúc (giờ VN)',
  })
  @IsOptional()
  @Matches(ISO_DATE_PATTERN)
  to?: string;
}
