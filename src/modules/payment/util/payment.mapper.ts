import { ServicePackage } from '../data-access/service-package.entity';
import { Transaction } from '../data-access/transaction.entity';
import { Wallet } from '../data-access/wallet.entity';
import { ServicePackageResponseDto } from '../dto/service-package-response.dto';
import { TransactionResponseDto } from '../dto/transaction-response.dto';
import { WalletResponseDto } from '../dto/wallet-response.dto';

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
    sepayTransactionId: transaction.sepayTransactionId
      ? Number(transaction.sepayTransactionId)
      : null,
    sepayRawPayload: transaction.sepayRawPayload ?? null,
    userId: transaction.userId ?? null,
    method: transaction.method ?? null,
    createdAt: transaction.createdAt,
  };
}

export function toWalletResponseDto(wallet: Wallet): WalletResponseDto {
  return {
    balance: wallet.balance,
    updatedAt: wallet.updatedAt,
  };
}

export function toServicePackageResponseDto(
  servicePackage: ServicePackage,
): ServicePackageResponseDto {
  return {
    id: servicePackage.id,
    name: servicePackage.name,
    price: servicePackage.price,
    durationDays: servicePackage.durationDays,
    targetRole: servicePackage.targetRole,
    description: servicePackage.description ?? null,
  };
}
