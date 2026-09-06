import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import {
  DEFAULT_TRANSACTIONS_LIMIT,
  DEFAULT_TRANSACTIONS_PAGE,
  MAX_TRANSACTIONS_LIMIT,
} from '../util/payment.constants';

export class ListTransactionsQueryDto {
  @ApiPropertyOptional({
    example: 1,
    default: DEFAULT_TRANSACTIONS_PAGE,
    description: 'Trang cần xem, bắt đầu từ 1.',
    minimum: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = DEFAULT_TRANSACTIONS_PAGE;

  @ApiPropertyOptional({
    example: 20,
    default: DEFAULT_TRANSACTIONS_LIMIT,
    description: 'Số bản ghi mỗi trang.',
    minimum: 1,
    maximum: MAX_TRANSACTIONS_LIMIT,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_TRANSACTIONS_LIMIT)
  limit: number = DEFAULT_TRANSACTIONS_LIMIT;
}
