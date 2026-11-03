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

export enum PackageTargetRole {
  ALL = 'all',
  STUDENT = 'student',
  LECTURER = 'lecturer',
}

// Nhân viên (admin/bảo vệ) và client chưa rõ vai trò thấy mọi gói; SV/GV chỉ thấy gói chung + gói của mình
export function isPackageForRole(
  target: PackageTargetRole,
  role?: string,
): boolean {
  if (!role || (role !== 'student' && role !== 'lecturer')) return true;
  return (
    target === PackageTargetRole.ALL || target === (role as PackageTargetRole)
  );
}

export enum PaymentMethod {
  WALLET = 'wallet',
  CASH = 'cash',
  BANK_TRANSFER = 'bank_transfer',
}

// Hoàn tiền gói chỉ được ghi có vào ví UniPark+ của chính người mua.
export enum RefundMethod {
  WALLET = 'WALLET',
}

export enum RefundRequestStatus {
  COMPLETED = 'COMPLETED',
}

// Tag trong bảng system_parameters điều khiển tính năng hoàn tiền gói (xem migration
// SeedPackageRefundParameters).
export const PACKAGE_REFUND_WINDOW_HOURS_TAG = 'PACKAGE_REFUND_WINDOW_HOURS';
export const PACKAGE_REFUND_ALLOW_IF_USED_TAG = 'PACKAGE_REFUND_ALLOW_IF_USED';

export enum PaymentErrorMessage {
  INSUFFICIENT_BALANCE = 'Số dư ví không đủ để thực hiện giao dịch',
  INVALID_TOPUP_AMOUNT = 'Số tiền nạp phải lớn hơn 0',
  PACKAGE_NOT_FOUND = 'Không tìm thấy gói dịch vụ',
  PACKAGE_NOT_FOR_ROLE = 'Gói này không dành cho vai trò của bạn',
  NO_ACTIVE_PACKAGE = 'Bạn không có gói tháng nào đang hiệu lực',
  WALLET_NOT_FOUND = 'Không tìm thấy ví',
  TRANSACTION_NOT_FOUND = 'Không tìm thấy giao dịch nạp tiền tương ứng',
  SIMULATION_NOT_ALLOWED = 'Luồng giả lập webhook chỉ khả dụng ngoài môi trường production',
  USER_PACKAGE_NOT_FOUND = 'Không tìm thấy gói đã mua tương ứng',
  PACKAGE_ALREADY_REFUNDED = 'Gói này đã được hoàn tiền trước đó',
  PACKAGE_REFUND_NOT_LATEST = 'Chỉ gói mới nhất bạn đã mua mới được hoàn tiền (đã có gói khác mua sau gói này)',
  PACKAGE_REFUND_WINDOW_EXPIRED = 'Đã quá thời hạn cho phép hoàn tiền gói này',
  PACKAGE_REFUND_ALREADY_USED = 'Gói này đã được sử dụng nên không thể hoàn tiền',
  PACKAGE_ALREADY_CANCELLED = 'Gói này đã được hủy và hoàn tiền trước đó',
  NO_CANCELLABLE_PACKAGE = 'Bạn không có gói tháng nào đang hiệu lực để hủy',
  REFUND_AMOUNT_CHANGED = 'Số tiền hoàn đã thay đổi so với lúc bạn xem, vui lòng kiểm tra lại trước khi hủy',
  NOTHING_TO_REFUND = 'Không có khoản tiền được hoàn theo chính sách hủy gói hiện tại. Hãy tắt tự gia hạn nếu không muốn gia hạn tiếp',
}

export const MIN_TOPUP_AMOUNT = 10_000;
export const MAX_TOPUP_AMOUNT = 50_000_000;

export const DEFAULT_TRANSACTIONS_PAGE = 1;
export const DEFAULT_TRANSACTIONS_LIMIT = 20;

/** Gói còn từ ngần này ngày trở xuống mới cho gia hạn (cộng dồn nối sau hạn cũ). */
export const RENEW_WINDOW_DAYS = 2;

/** Cron chỉ tự gia hạn gói hết hạn trong khoảng này - gói bỏ lâu rồi thì thôi. */
export const AUTO_RENEW_GRACE_HOURS = 24;

// --- Chính sách hủy gói (xem util/package-refund.util.ts) ---
/** Hủy trong ngần này giờ kể từ lúc mua và chưa gửi xe lượt nào thì hoàn 100%. */
export const FULL_REFUND_WINDOW_HOURS = 24;
/** Phí hủy (%) khấu trừ trên phần ngày chưa dùng khi không thuộc diện hoàn 100%. */
export const CANCELLATION_FEE_PERCENT = 20;
/** Gói còn ít hơn ngần này ngày tròn thì không hoàn tiền (và không cho hủy nếu cả lần hủy = 0đ). */
export const MIN_REFUNDABLE_REMAINING_DAYS = 1;
export const MAX_TRANSACTIONS_LIMIT = 100;

export const WALLET_MONEY_COLUMN_PRECISION = 15;
export const WALLET_MONEY_COLUMN_SCALE = 2;
