import { Transaction } from '../data-access/transaction.entity';
import { TransactionResponseDto } from '../dto/transaction-response.dto';

export function toTransactionResponseDto(
  transaction: Transaction,
): TransactionResponseDto {
  return {
    id: transaction.id,
    userId: transaction.userId,
    amount: transaction.amount,
    method: transaction.method,
    status: transaction.status,
    createdAt: transaction.createdAt,
  };
}
