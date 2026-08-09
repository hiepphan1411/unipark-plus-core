import { PaymentMethod, PaymentStatus } from '../util/payment.constants';

export class TransactionResponseDto {
  id!: string;
  userId!: string;
  amount!: string;
  method!: PaymentMethod;
  status!: PaymentStatus;
  createdAt!: Date;
}
