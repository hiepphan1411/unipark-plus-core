export const VEHICLE_CHECKIN_MODULE_NAME = 'vehicle-checkin';

export enum CheckinStatus {
  CHECKED_IN = 'checked_in',
  CHECKED_OUT = 'checked_out',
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
}

export const VEHICLE_CHECKIN_MQTT_TOPICS = {
  GATE_RFID: 'gate/rfid',
  GATE_BARRIER: 'gate/barrier',
  GATE_CAMERA: 'gate/camera',
} as const;
