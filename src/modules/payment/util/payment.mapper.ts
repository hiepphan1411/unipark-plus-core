import { ServicePackage } from '../data-access/service-package.entity';
import { UserPackage } from '../data-access/user-package.entity';
import { ActivePackageResponseDto } from '../dto/active-package-response.dto';
import { RENEW_WINDOW_DAYS } from './payment.constants';
import { Transaction } from '../data-access/transaction.entity';
import { Wallet } from '../data-access/wallet.entity';
import { ServicePackageResponseDto } from '../dto/service-package-response.dto';
import { TransactionResponseDto } from '../dto/transaction-response.dto';
import { WalletResponseDto } from '../dto/wallet-response.dto';
import { PackageRefundRequest } from '../data-access/package-refund-request.entity';
import { PackageRefundRequestResponseDto } from '../dto/package-refund.dto';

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

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * `latest` = gói có hạn xa nhất trong các gói còn hiệu lực (repository đã sắp xếp sẵn).
 * Các gói mua chồng nhau chạy song song, nên thời điểm hết miễn phí chính là hạn của gói này.
 */
export function toActivePackageResponseDto(
  latest: UserPackage,
  activeCount: number,
  now: Date = new Date(),
  renewWindowDays: number = RENEW_WINDOW_DAYS,
): ActivePackageResponseDto {
  const daysLeft = Math.max(
    0,
    Math.ceil((latest.expiresAt.getTime() - now.getTime()) / MS_PER_DAY),
  );
  return {
    userPackageId: latest.id,
    packageId: latest.packageId,
    name: latest.servicePackage?.name ?? '',
    purchasedAt: latest.purchasedAt,
    expiresAt: latest.expiresAt,
    daysLeft,
    activeCount,
    autoRenew: latest.autoRenew,
    renewable: daysLeft <= renewWindowDays,
  };
}

export function toPackageRefundRequestResponseDto(
  request: PackageRefundRequest,
): PackageRefundRequestResponseDto {
  return {
    id: request.id,
    userPackageId: request.userPackageId,
    userId: request.userId,
    packageName: request.userPackage?.servicePackage?.name ?? '',
    amount: Number(request.amount),
    refundMethod: request.refundMethod,
    status: request.status,
    requestedAt: request.requestedAt,
    processedAt: request.processedAt,
  };
}
