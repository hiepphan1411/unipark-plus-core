import {
  PaymentMethod,
  TransactionStatus,
  TransactionType,
} from '../util/payment.constants';

export class TransactionResponseDto {
  id!: number;
  walletId!: number;
  amount!: string;
  type!: TransactionType;
  status!: TransactionStatus;
  referenceCode!: string | null;
  sepayTransactionId?: number | null;
  sepayRawPayload?: Record<string, unknown> | null;
  userId?: number | null;
  method?: PaymentMethod | null;
  createdAt!: Date;
}

export interface PaginatedTransactionsResponseDto {
  items: TransactionResponseDto[];
  total: number;
  page: number;
  limit: number;
}
