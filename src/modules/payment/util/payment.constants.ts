export const PAYMENT_MODULE_NAME = 'payment';

export enum TransactionType {
  TOPUP = 'TOPUP',
  PARKING_FEE = 'PARKING_FEE',
  PACKAGE_PURCHASE = 'PACKAGE_PURCHASE',
  REFUND = 'REFUND',
}

export enum TransactionStatus {
  PENDING = 'PENDING',
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
}

export { TransactionStatus as PaymentStatus };

export enum PaymentMethod {
  WALLET = 'wallet',
  CASH = 'cash',
  BANK_TRANSFER = 'bank_transfer',
}

export enum PaymentErrorMessage {
  INSUFFICIENT_BALANCE = 'Số dư ví không đủ để thực hiện giao dịch',
  INVALID_TOPUP_AMOUNT = 'Số tiền nạp phải lớn hơn 0',
  PACKAGE_NOT_FOUND = 'Không tìm thấy gói dịch vụ',
  TRANSACTION_NOT_FOUND = 'Không tìm thấy giao dịch nạp tiền tương ứng',
  SIMULATION_NOT_ALLOWED = 'Luồng giả lập webhook chỉ khả dụng ngoài môi trường production',
}

export const MIN_TOPUP_AMOUNT = 10_000;
export const MAX_TOPUP_AMOUNT = 50_000_000;

export const DEFAULT_TRANSACTIONS_PAGE = 1;
export const DEFAULT_TRANSACTIONS_LIMIT = 20;
export const MAX_TRANSACTIONS_LIMIT = 100;

export const WALLET_MONEY_COLUMN_PRECISION = 15;
export const WALLET_MONEY_COLUMN_SCALE = 2;
