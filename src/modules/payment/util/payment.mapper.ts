import { Transaction } from '../data-access/transaction.entity';
import { TransactionResponseDto } from '../dto/transaction-response.dto';

export function toTransactionResponseDto(
  transaction: Transaction,
): TransactionResponseDto {
  return {
    id: transaction.id,
    walletId: transaction.walletId,
    amount: transaction.amount,
    type: transaction.type,
    status: transaction.status,
    referenceCode: transaction.referenceCode ?? null,
    sepayTransactionId: transaction.sepayTransactionId ?? null,
    sepayRawPayload: transaction.sepayRawPayload ?? null,
    userId: transaction.userId ?? null,
    method: transaction.method ?? null,
    createdAt: transaction.createdAt,
  };
}
