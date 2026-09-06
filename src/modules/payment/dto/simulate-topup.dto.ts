import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';

// Chỉ dùng cho luồng dev test nạp tiền không qua SePay thật (xem PaymentService.simulateTopupWebhook).
export class SimulateTopupDto {
  @ApiProperty({
    example: 'UP7K9QXZ2B',
    description:
      'referenceCode của giao dịch TOPUP đang chờ (PENDING) - lấy từ response của POST /payment/topup.',
  })
  @IsString()
  @Length(1, 32)
  referenceCode!: string;
}
