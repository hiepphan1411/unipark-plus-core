import {
  PaymentMethod,
  TransactionStatus,
  TransactionType,
} from '../util/payment.constants';

export class TransactionResponseDto {
  id!: string;
  walletId!: string;
  amount!: string;
  type!: TransactionType;
  status!: TransactionStatus;
  referenceCode?: string | null;
  sepayTransactionId?: number | null;
  sepayRawPayload?: string | null;
  userId?: number | null;
  method?: PaymentMethod | null;
  createdAt!: Date;
}
