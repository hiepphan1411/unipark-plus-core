export const NOTIFICATION_MODULE_NAME = 'notification';

/**
 * Loại thông báo - client dùng giá trị này để chọn icon/màu và quyết định màn hình đích khi
 * người dùng tap vào thông báo (kèm theo trường `data`).
 */
export enum NotificationType {
  CHECKIN_SUCCESS = 'CHECKIN_SUCCESS',
  CHECKOUT_SUCCESS = 'CHECKOUT_SUCCESS',
  VIOLATION_DETECTED = 'VIOLATION_DETECTED',
  VIOLATION_COMPLAINT_RESOLVED = 'VIOLATION_COMPLAINT_RESOLVED',
  /** Camera giám sát thấy xe đậu lệch - đang đếm ngược ân hạn, mở màn "Cảnh báo đậu xe" */
  PARKING_ALIGNMENT_WARNING = 'PARKING_ALIGNMENT_WARNING',
  /** Xe đã được chỉnh đúng vị trí trong thời gian ân hạn - không bị trừ điểm */
  PARKING_ALIGNMENT_RESOLVED = 'PARKING_ALIGNMENT_RESOLVED',
  PAYMENT_TOPUP_SUCCESS = 'PAYMENT_TOPUP_SUCCESS',
  PAYMENT_BALANCE_LOW = 'PAYMENT_BALANCE_LOW',
  PACKAGE_EXPIRING = 'PACKAGE_EXPIRING',
  PACKAGE_EXPIRED = 'PACKAGE_EXPIRED',
  PACKAGE_RENEWED = 'PACKAGE_RENEWED',
  PACKAGE_CANCELLED = 'PACKAGE_CANCELLED',
  NEW_DEVICE_LOGIN = 'NEW_DEVICE_LOGIN',
  /** Yêu cầu cấp thẻ RFID được duyệt / từ chối / đã cấp thẻ - mở màn "Thẻ của tôi" */
  RFID_CARD_REQUEST_UPDATED = 'RFID_CARD_REQUEST_UPDATED',
  /** Lịch trực của bảo vệ vừa được thêm, sửa hoặc gỡ ca */
  GUARD_SHIFT_UPDATED = 'GUARD_SHIFT_UPDATED',
  /** Bảo vệ gửi đơn xin nghỉ - gửi cho Admin */
  GUARD_LEAVE_REQUESTED = 'GUARD_LEAVE_REQUESTED',
  /** Đơn xin nghỉ được duyệt / từ chối / thu hồi - gửi cho bảo vệ */
  GUARD_LEAVE_REVIEWED = 'GUARD_LEAVE_REVIEWED',
  /** Báo mất xe: tiếp nhận, đang xác minh, kết luận - chủ xe mở màn Báo mất xe; bảo vệ mở màn web */
  LOST_VEHICLE_REPORT_UPDATED = 'LOST_VEHICLE_REPORT_UPDATED',
  /** Máy chủ: một thành phần ngừng, chậm hoặc hoạt động lại - chỉ gửi admin */
  SYSTEM_HEALTH_ALERT = 'SYSTEM_HEALTH_ALERT',
  /** Lên lịch hoặc huỷ lịch đổi phí gửi xe - mở màn Ví, nơi có bảng phí */
  PRICING_CHANGED = 'PRICING_CHANGED',
  SYSTEM_ANNOUNCEMENT = 'SYSTEM_ANNOUNCEMENT',
}

/**
 * Mức gửi của một thông báo - góp ý hội đồng: xe vào/ra thường ngày không đáng một push.
 * PUSH: lưu hộp thư + push FCM + WebSocket (cần chủ xe để ý: nợ phí, vi phạm, xe ra bằng tay).
 * INBOX: lưu hộp thư + WebSocket, không push (có tiền đi ra nhưng không cần làm gì).
 * LIVE: chỉ WebSocket khi app đang mở, để thẻ "xe hiện tại" tự làm mới - không lưu, không push.
 */
export enum NotificationDelivery {
  PUSH = 'PUSH',
  INBOX = 'INBOX',
  LIVE = 'LIVE',
}

/** Nền tảng của thiết bị đã đăng ký FCM token - client tự khai khi gửi token lên. */
export enum DevicePlatform {
  ANDROID = 'ANDROID',
  IOS = 'IOS',
  WEB = 'WEB',
}

export enum NotificationErrorMessage {
  NOTIFICATION_NOT_FOUND = 'Không tìm thấy thông báo',
}

/**
 * Mã lỗi FCM cho biết token phía client đã vô hiệu (gỡ app, xóa dữ liệu, token hết hạn).
 * Gặp các mã này thì xóa token khỏi DB, nếu không mỗi lần gửi push sau đó đều lỗi lặp lại.
 *
 * KHÔNG thêm `messaging/invalid-argument` vào đây: Firebase trả mã này cho cả trường hợp payload
 * sai (ví dụ data chứa giá trị không phải string), khi đó mọi token trong lô đều báo lỗi giống nhau
 * và sẽ xóa sạch thiết bị của user chỉ vì một bug ở phía Backend. Mã này vẫn được ghi log để theo dõi.
 */
export const FCM_INVALID_TOKEN_ERROR_CODES: readonly string[] = [
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
];

export const DEFAULT_NOTIFICATIONS_PAGE = 1;
export const DEFAULT_NOTIFICATIONS_LIMIT = 20;
export const MAX_NOTIFICATIONS_LIMIT = 100;

export const NOTIFICATION_TITLE_MAX_LENGTH = 200;

/** Số ngày giữ thông báo trước khi CronJob dọn - ghi đè bằng NOTIFICATION_RETENTION_DAYS. */
export const DEFAULT_NOTIFICATION_RETENTION_DAYS = 90;

/** Namespace + tên event WebSocket của kênh thông báo real-time. */
/**
 * Kênh thông báo Android mà app mobile tạo sẵn (usePushNotifications.ts, importance MAX) - gửi
 * vào kênh này thì push hiện dạng banner nổi thay vì rơi vào kênh mặc định im lặng.
 */
export const FCM_ANDROID_CHANNEL_ID = 'default';

export const NOTIFICATION_WS_NAMESPACE = '/ws/notification';
export const NOTIFICATION_WS_EVENT = 'notification:new';

/**
 * Số user được xử lý đồng thời khi broadcast. Gửi hết một lượt cho vài nghìn user sẽ mở quá
 * nhiều kết nối DB và request tới FCM cùng lúc; chia lô nhỏ đổi một chút thời gian lấy sự ổn định.
 */
export const NOTIFICATION_BROADCAST_CONCURRENCY = 25;
