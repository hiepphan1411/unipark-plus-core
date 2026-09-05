import { IsString, Length } from 'class-validator';

// Chỉ dùng cho luồng dev test nạp tiền không qua SePay thật (xem PaymentService.simulateTopupWebhook).
export class SimulateTopupDto {
  @IsString()
  @Length(1, 32)
  referenceCode!: string;
}
