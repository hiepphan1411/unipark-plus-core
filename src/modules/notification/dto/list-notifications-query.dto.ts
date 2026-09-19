import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import {
  DEFAULT_NOTIFICATIONS_LIMIT,
  DEFAULT_NOTIFICATIONS_PAGE,
  MAX_NOTIFICATIONS_LIMIT,
} from '../util/notification.constants';

export class ListNotificationsQueryDto {
  @ApiPropertyOptional({
    example: 1,
    default: DEFAULT_NOTIFICATIONS_PAGE,
    description: 'Trang cần xem, bắt đầu từ 1.',
    minimum: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = DEFAULT_NOTIFICATIONS_PAGE;

  @ApiPropertyOptional({
    example: 20,
    default: DEFAULT_NOTIFICATIONS_LIMIT,
    description: 'Số bản ghi mỗi trang.',
    minimum: 1,
    maximum: MAX_NOTIFICATIONS_LIMIT,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_NOTIFICATIONS_LIMIT)
  limit: number = DEFAULT_NOTIFICATIONS_LIMIT;
}
