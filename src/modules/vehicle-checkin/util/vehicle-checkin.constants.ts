export const VEHICLE_CHECKIN_MODULE_NAME = 'vehicle-checkin';

export enum CheckinStatus {
  CHECKED_IN = 'checked_in',
  CHECKED_OUT = 'checked_out',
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
  CARD_NOT_FOUND = 'Thẻ RFID không tồn tại hoặc đã bị vô hiệu hoá',
  NO_REGISTERED_VEHICLE = 'Chủ thẻ chưa đăng ký phương tiện nào',
  PLATE_MISMATCH = 'Biển số nhận diện không khớp với phương tiện đã đăng ký',
}

export const VEHICLE_CHECKIN_MQTT_TOPICS = {
  ENTRY_RFID: 'unipark/gate/entry/rfid',
  EXIT_RFID: 'unipark/gate/exit/rfid',
  ENTRY_BARRIER_COMMAND: 'unipark/gate/entry/barrier/command',
  ENTRY_BARRIER_STATUS: 'unipark/gate/entry/barrier/status',
  ALERT_MANUAL_OVERRIDE: 'unipark/alert/manual-override',
} as const;
