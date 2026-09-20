// Payload các sự kiện realtime bắn qua GateMonitorGateway (namespace /ws/gate-monitor).
// Không phải DTO nhận request (không cần class-validator) - chỉ định hình dữ liệu emit ra
// socket, dùng chung giữa backend (feature/gate-monitor.gateway.ts) và tài liệu cho frontend.

export interface GateMonitorCardOwner {
  id: number;
  fullName: string | null;
  email: string;
  phoneNumber: string | null;
}

export interface GateEntryAttemptSessionInfo {
  id: string | number;
  entryPlate: string;
  entryTime: string;
}

export type GateEntryAttemptOutcome =
  | 'MATCHED'
  | 'AI_LOW_CONFIDENCE'
  | 'PLATE_MISMATCH';

export interface GateEntryAttemptPayload {
  cardUid: string;
  outcome: GateEntryAttemptOutcome;
  // Số lần AI thất bại liên tiếp tính đến thời điểm này (0 khi outcome = MATCHED).
  attemptCount: number;
  detectedPlate: string | null;
  entryImage: string | null;
  // true khi đã đủ 3 lần thất bại liên tiếp - màn giám sát bật cảnh báo + cho phép khẩn cấp.
  requiresEmergency: boolean;
  cardOwner: GateMonitorCardOwner | null;
  session?: GateEntryAttemptSessionInfo;
}

export interface ManualOverridePressedPayload {
  gate: string;
  reason: string | null;
}
