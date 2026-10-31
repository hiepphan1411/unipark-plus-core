export const VEHICLE_CHECKIN_MODULE_NAME = 'vehicle-checkin';

export enum CheckinStatus {
  CHECKED_IN = 'checked_in',
  CHECKED_OUT = 'checked_out',
  // Đã ghi nhận giờ ra + tính phí, nhưng đang chờ khách vãng lai quét QR SePay chuyển khoản -
  // chỉ chuyển sang CHECKED_OUT khi webhook xác nhận đủ tiền (xem confirmSepayPayment).
  AWAITING_PAYMENT = 'awaiting_payment',
}

// Danh mục loại phương tiện được nhận gửi trong bãi.
export enum VehicleType {
  MOTORBIKE = 'motorbike',
  ELECTRIC_MOTORBIKE = 'electric_motorbike',
  ELECTRIC_BIKE = 'electric_bike',
  CAR = 'car',
}

export enum CameraType {
  ENTRY_GATE = 'entry_gate',
  EXIT_GATE = 'exit_gate',
  SURVEILLANCE = 'surveillance',
  // Camera khuôn mặt của luồng khách vãng lai - 1 con dùng chung cho cả lượt vào và lượt ra
  FACE = 'face',
}

export enum VehicleCheckinErrorMessage {
  VEHICLE_NOT_FOUND = 'Vehicle not found',
  VEHICLE_ALREADY_CHECKED_IN = 'Vehicle is already checked in',
  SESSION_NOT_FOUND = 'Checkin session not found',
  IMAGE_REQUIRED = 'Ảnh xe (field "image") là bắt buộc',
  PLATE_CONFIDENCE_TOO_LOW = 'Không nhận diện được biển số với độ tin cậy đủ cao (>= 0.8)',
  AI_SERVICE_UNAVAILABLE = 'Không gọi được AI service để nhận diện biển số',
  PLATE_ALREADY_REGISTERED = 'Biển số này đã được đăng ký cho một tài khoản khác',
  VEHICLE_NOT_OWNED = 'Phương tiện không thuộc về tài khoản này',
  CARD_NOT_FOUND = 'Thẻ RFID không tồn tại, đang bị chủ thẻ khoá hoặc đã bị vô hiệu hoá',
  NO_REGISTERED_VEHICLE = 'Chủ thẻ chưa đăng ký phương tiện nào',
  PLATE_MISMATCH = 'Biển số nhận diện không khớp với phương tiện đã đăng ký',
  CARD_ALREADY_OWNED = 'Thẻ này đang được gán cho một tài khoản khác',
  ACCOUNT_NOT_FOUND_OR_DELETED = 'Không tìm thấy tài khoản hoặc tài khoản đã bị xoá',
  CARD_UID_NOT_FOUND = 'Không tìm thấy thẻ RFID với UID này',
  WALKIN_RUN_IN_PROGRESS = 'Cổng này đang xử lý 1 lượt khách vãng lai khác',
  WALKIN_NO_RUN = 'Không có lượt khách vãng lai nào đang chạy ở cổng này',
  FACE_SERVICE_UNAVAILABLE = 'Không gọi được AI service để nhận diện khuôn mặt',
  CAMERA_NOT_CONFIGURED = 'Chưa cấu hình camera (camera_configs.ip_camera)',
  CARD_ALREADY_PARKED = 'Thẻ RFID này đang gắn với 1 xe chưa ra khỏi bãi - mỗi thẻ chỉ có 1 phiên gửi xe tại 1 thời điểm',
  ACCOUNT_ALREADY_PARKED = 'Tài khoản đang có xe gửi trong bãi - phải check-out xe đó trước khi vào lượt mới',
  PLATE_ALREADY_IN_LOT = 'Biển số này đang có phiên gửi xe trong bãi - phải check-out trước khi vào lượt mới',
  PLATE_RECOGNITION_FAILED = 'Không nhận diện được biển số đủ tin cậy sau nhiều lần thử, vui lòng chụp lại ảnh rõ nét hơn',
  PHONE_ACCOUNT_INVALID = 'Tài khoản không còn hoạt động nên không dùng được điện thoại ở cổng',
  PHONE_TAP_NOT_FOUND = 'Lượt chạm không tồn tại hoặc đã hết hạn - bấm Bắt đầu chạm lại',
  PHONE_TAP_TOKEN_INVALID = 'Mã lượt chạm không hợp lệ, đã dùng hoặc đã hết hạn',
  LOT_FULL = 'Bãi đã hết chỗ',
  PHONE_TAP_FAILED = 'Lỗi hệ thống khi xử lý lượt chạm điện thoại',
}

// Cách xử lý phí khi checkout - trả về cho client biết đã miễn phí, đã trừ ví, đã ghi nợ hay
// đang chờ khách vãng lai quét QR SePay.
export enum CheckoutPaymentMethod {
  ACTIVE_PACKAGE = 'ACTIVE_PACKAGE',
  WALLET_DEDUCTED = 'WALLET_DEDUCTED',
  // Khách đã đăng ký nhưng ví không đủ - đã ghi nợ (Transaction PENDING), xe vẫn được rời bãi.
  WALLET_DEBT = 'WALLET_DEBT',
  // Khách vãng lai (không tài khoản) - đã sinh QR SePay, đang chờ chuyển khoản đủ tiền mới
  // đóng phiên (xem confirmSepayPayment).
  SEPAY_PENDING = 'SEPAY_PENDING',
}

export const VEHICLE_CHECKIN_MQTT_TOPICS = {
  ENTRY_RFID: 'unipark/gate/entry/rfid',
  EXIT_RFID: 'unipark/gate/exit/rfid',
  ENTRY_BARRIER_COMMAND: 'unipark/gate/entry/barrier/command',
  EXIT_BARRIER_COMMAND: 'unipark/gate/exit/barrier/command',
  ENTRY_BARRIER_STATUS: 'unipark/gate/entry/barrier/status',
  EXIT_BARRIER_STATUS: 'unipark/gate/exit/barrier/status',
  ENTRY_EMERGENCY_SCAN: 'unipark/gate/entry/emergency-scan',
  EXIT_EMERGENCY_SCAN: 'unipark/gate/exit/emergency-scan',
  ALERT_MANUAL_OVERRIDE: 'unipark/alert/manual-override',
  // Khách vãng lai: HC-SR04 thấy xe đứng trước cổng mà không ai quẹt thẻ -> BE chạy luồng
  // khuôn mặt + biển số. Chỉ xử lý khi công tắc trên web đang bật.
  ENTRY_VEHICLE_DETECTED: 'unipark/gate/entry/vehicle-detected',
  EXIT_VEHICLE_DETECTED: 'unipark/gate/exit/vehicle-detected',
  // Retained - bật/tắt + ngưỡng nhận diện siêu âm cho devkit (mặc định tắt)
  WALKIN_DETECTION_CONFIG: 'unipark/gate/walkin-detection',
  // Retained - số chỗ trống chuẩn của BE cho LED 4 số / LED ô đỗ trên ESP32
  PARKING_SLOTS: 'unipark/parking/slots',
  // Khách vãng lai chờ chuyển khoản ở cổng ra: màn TFT của Super Mini vẽ mã VietQR từ chuỗi EMV.
  // Thanh toán xong không có tin riêng - lệnh OPEN source SEPAY_CONFIRMED là tín hiệu tắt QR.
  EXIT_PAYMENT_DISPLAY: 'unipark/gate/exit/payment',
} as const;

/**
 * Mã lý do kèm DENY của luồng khách vãng lai (field "code") - loa/màn của Super Mini đổi mã này
 * thành câu thông báo. "reason" vẫn là câu mô tả đầy đủ cho log.
 */
export enum WalkInDenyCode {
  FACE_TIMEOUT = 'FACE_TIMEOUT',
  FACE_MISMATCH = 'FACE_MISMATCH',
  PLATE_UNREADABLE = 'PLATE_UNREADABLE',
  WALKIN_SESSION_NOT_FOUND = 'WALKIN_SESSION_NOT_FOUND',
  PLATE_ALREADY_PARKED = 'PLATE_ALREADY_PARKED',
  CAMERA_NOT_CONFIGURED = 'CAMERA_NOT_CONFIGURED',
  CANCELLED = 'CANCELLED',
  SYSTEM_ERROR = 'SYSTEM_ERROR',
}

// ============================================================
// Điện thoại Android làm thẻ ở đầu đọc RFID (xem feature/phone-tap.service.ts)
//
// Điện thoại phát UID ngẫu nhiên mỗi lần chạm nên KHÔNG nhận diện người bằng UID. App giả lập
// một thẻ ISO 14443-4 (HCE) có ứng dụng riêng PHONE_HCE_AID: khách bấm "Bắt đầu chạm" thì app
// xin một MÃ LƯỢT CHẠM dùng một lần, đầu đọc MFRC522 hỏi ứng dụng đó và nhận lại mã, rồi gửi lên
// cùng topic RFID. BE đổi mã ra tài khoản; ứng dụng của tài khoản được đại diện bằng "thẻ ảo"
// PHONE-<userId> để đi đúng luồng camera + AI + đối chiếu biển số của thẻ RFID.
// ============================================================

/**
 * Mã ứng dụng UniPark+ trên điện thoại (ISO 7816 AID): F0 (dải mã riêng) + "UNIPARK".
 * Phải khớp firmware (HCE_SELECT_UNIPARK) và aid-filter của app (modules/unipark-hce).
 */
export const PHONE_HCE_AID = 'F0554E495041524B';

/** Thời gian mã lượt chạm còn hiệu lực kể từ lúc khách bấm "Bắt đầu chạm". */
export const PHONE_TAP_TOKEN_TTL_SECONDS = 60;

/** Giữ kết quả lượt chạm để app hỏi lại sau khi xử lý xong (và khi mạng chập chờn). */
export const PHONE_TAP_RESULT_TTL_SECONDS = 600;

/** Tiền tố thẻ ảo của ứng dụng. Firmware chỉ gửi UID dạng hex nên không bao giờ trùng. */
export const PHONE_CREDENTIAL_PREFIX = 'PHONE-';

export function toPhoneCredential(userId: number): string {
  return `${PHONE_CREDENTIAL_PREFIX}${userId}`;
}

/** userId của thẻ ảo PHONE-<userId>; null nếu là UID thẻ thật. */
export function parsePhoneCredential(
  cardUid: string | null | undefined,
): number | null {
  const match = /^PHONE-(\d+)$/.exec(cardUid ?? '');
  return match ? Number(match[1]) : null;
}

/**
 * Khoá làn tự hết hạn sau ngần này - phòng tiến trình chết giữa luồng mà không nhả khoá.
 * Dài hơn thời gian một lượt camera + AI chậm nhất, ngắn hơn thời gian khách chịu đứng chờ.
 */
export const GATE_LANE_LOCK_TTL_MS = 60_000;

/** Kết quả một lượt chạm điện thoại - app đổi mã này thành câu hướng dẫn. */
export enum PhoneTapOutcome {
  MATCHED = 'MATCHED',
  GATE_BUSY = 'GATE_BUSY',
  LOT_FULL = 'LOT_FULL',
  ACCOUNT_INVALID = 'ACCOUNT_INVALID',
  ALREADY_PARKED = 'ALREADY_PARKED',
  NO_REGISTERED_VEHICLE = 'NO_REGISTERED_VEHICLE',
  SESSION_NOT_FOUND = 'SESSION_NOT_FOUND',
  CAMERA_ERROR = 'CAMERA_ERROR',
  AI_LOW_CONFIDENCE = 'AI_LOW_CONFIDENCE',
  PLATE_MISMATCH = 'PLATE_MISMATCH',
  SYSTEM_ERROR = 'SYSTEM_ERROR',
}
