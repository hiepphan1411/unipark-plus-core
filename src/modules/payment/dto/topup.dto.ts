import { IsInt, Max, Min } from 'class-validator';
import { MAX_TOPUP_AMOUNT, MIN_TOPUP_AMOUNT } from '../util/payment.constants';

export class TopupDto {
  @IsInt()
  @Min(MIN_TOPUP_AMOUNT)
  @Max(MAX_TOPUP_AMOUNT)
  amount!: number;
}

export interface TopupResponseDto {
  referenceCode: string;
  amount: number;
  bankAccountNumber: string;
  bankAccountName: string;
  bankBin: string;
  qrCode: string; // data URL (base64 PNG) sẵn sàng gắn vào <img src="...">
}
