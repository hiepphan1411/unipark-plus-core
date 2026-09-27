import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, Min } from 'class-validator';

export class DevSimulateTransferDto {
  @ApiPropertyOptional({
    example: 50000,
    description:
      'Số tiền chuyển giả lập - bỏ trống = đúng số tiền của yêu cầu nạp.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  transferAmount?: number;

  @ApiPropertyOptional({
    example: 1727434200123,
    description:
      'Id giao dịch SePay - gửi lại id của lần trước để test chống trùng webhook.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sepayTransactionId?: number;
}
