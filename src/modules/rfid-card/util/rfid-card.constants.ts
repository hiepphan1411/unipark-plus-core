export const RFID_CARD_AUDIT_CONTEXT = 'RfidCard';

/** Trạng thái thẻ suy ra từ is_active + locked_at + lost_at (không lưu thành cột riêng). */
export enum RfidCardStatus {
  ACTIVE = 'ACTIVE',
  /** Chủ thẻ tự khoá tạm - cổng từ chối, mở lại được trên app */
  LOCKED = 'LOCKED',
  /** Chủ thẻ báo mất - vô hiệu vĩnh viễn, phải đăng ký thẻ thay thế theo đợt */
  LOST = 'LOST',
  /** Quản trị thu hồi */
  REVOKED = 'REVOKED',
}

export enum RfidCardRequestType {
  NEW = 'NEW',
  /** Cấp lại sau khi báo mất thẻ */
  REPLACEMENT = 'REPLACEMENT',
}

export enum RfidCardRequestStatus {
  PENDING = 'PENDING',
  /** Đã duyệt, đang in thẻ / chờ chủ thẻ tới nhận */
  APPROVED = 'APPROVED',
  ISSUED = 'ISSUED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

/** Yêu cầu còn "đang chạy" - mỗi tài khoản chỉ được có 1 yêu cầu ở các trạng thái này */
export const OPEN_REQUEST_STATUSES: readonly RfidCardRequestStatus[] = [
  RfidCardRequestStatus.PENDING,
  RfidCardRequestStatus.APPROVED,
];

/** Yêu cầu bị huỷ/từ chối trả lại suất cho đợt */
export const RELEASED_REQUEST_STATUSES: readonly RfidCardRequestStatus[] = [
  RfidCardRequestStatus.CANCELLED,
  RfidCardRequestStatus.REJECTED,
];

export enum RfidCardBatchStatus {
  UPCOMING = 'UPCOMING',
  OPEN = 'OPEN',
  /** Đang trong thời gian đăng ký nhưng đã hết suất */
  FULL = 'FULL',
  CLOSED = 'CLOSED',
}

/** Lý do chưa đăng ký được thẻ mới - app dùng để hiện lời nhắc đúng */
export enum RfidRegisterBlockReason {
  HAS_USABLE_CARD = 'HAS_USABLE_CARD',
  HAS_OPEN_REQUEST = 'HAS_OPEN_REQUEST',
}

/** Số yêu cầu gần nhất trả về cho màn "Thẻ của tôi" */
export const MY_REQUEST_HISTORY_LIMIT = 10;

export enum RfidCardErrorMessage {
  CARD_NOT_FOUND = 'Không tìm thấy thẻ RFID của bạn',
  CARD_NOT_USABLE = 'Thẻ đã báo mất hoặc đã bị thu hồi',
  CARD_ALREADY_LOCKED = 'Thẻ đang bị khoá',
  CARD_NOT_LOCKED = 'Thẻ đang không bị khoá',
  CARD_OWNED = 'CARD_ALREADY_OWNED',
  CARD_UID_REQUIRED = 'Vui lòng nhập UID thẻ',
  BATCH_NOT_FOUND = 'Không tìm thấy đợt đăng ký thẻ',
  BATCH_NOT_OPEN = 'Đợt đăng ký chưa mở hoặc đã kết thúc',
  BATCH_FULL = 'Đợt đăng ký đã hết suất',
  BATCH_TIME_INVALID = 'Thời gian kết thúc phải sau thời gian bắt đầu',
  BATCH_CAPACITY_TOO_LOW = 'Số suất không được nhỏ hơn số yêu cầu đã nhận',
  BATCH_HAS_REQUESTS = 'Đợt đã có người đăng ký - chỉ có thể đóng, không xoá được',
  BATCH_ALREADY_CLOSED = 'Đợt đăng ký đã đóng',
  HAS_USABLE_CARD = 'Bạn đang có thẻ còn hiệu lực - chỉ đăng ký thẻ mới khi đã báo mất thẻ cũ',
  HAS_OPEN_REQUEST = 'Bạn đã có một yêu cầu cấp thẻ đang được xử lý',
  REQUEST_NOT_FOUND = 'Không tìm thấy yêu cầu cấp thẻ',
  REQUEST_NOT_CANCELLABLE = 'Chỉ huỷ được yêu cầu đang chờ duyệt',
  REQUEST_NOT_PROCESSABLE = 'Yêu cầu đã được xử lý xong',
}
