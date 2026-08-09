export const PAYMENT_MODULE_NAME = 'payment';

export enum PaymentStatus {
  PENDING = 'pending',
  SUCCESS = 'success',
  FAILED = 'failed',
}

export enum PaymentMethod {
  WALLET = 'wallet',
  CASH = 'cash',
  BANK_TRANSFER = 'bank_transfer',
}

export enum PaymentErrorMessage {
  INSUFFICIENT_BALANCE = 'Insufficient wallet balance',
  TRANSACTION_NOT_FOUND = 'Transaction not found',
}
