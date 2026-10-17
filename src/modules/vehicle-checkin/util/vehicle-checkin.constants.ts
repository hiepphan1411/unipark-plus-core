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
  PLATE_RECOGNITION_FAILED = 'Không nhận diện được biển số đủ tin cậy sau nhiều lần thử, vui lòng chụp lại ảnh rõ nét hơn',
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
} as const;
