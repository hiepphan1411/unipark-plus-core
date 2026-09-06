export const PAYMENT_MODULE_NAME = 'payment';

export enum TransactionType {
  TOPUP = 'topup',
  PARKING_FEE = 'parking_fee',
  PACKAGE_PURCHASE = 'package_purchase',
  REFUND = 'refund',
}

export enum TransactionStatus {
  PENDING = 'pending',
  SUCCESS = 'success',
  FAILED = 'failed',
}

export { TransactionStatus as PaymentStatus };

export enum PaymentMethod {
  WALLET = 'wallet',
  CASH = 'cash',
  BANK_TRANSFER = 'bank_transfer',
}

export enum PaymentErrorMessage {
  INSUFFICIENT_BALANCE = 'Insufficient wallet balance',
  TRANSACTION_NOT_FOUND = 'Transaction not found',
}
