import { IsEnum, IsNumberString, IsString } from 'class-validator';
import { PaymentMethod } from '../util/payment.constants';

export class CreateTransactionDto {
  @IsString()
  userId!: string;

  @IsNumberString()
  amount!: string;

  @IsEnum(PaymentMethod)
  method!: PaymentMethod;
}
