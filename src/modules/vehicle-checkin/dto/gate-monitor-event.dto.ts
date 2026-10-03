// Payload các sự kiện realtime bắn qua GateMonitorGateway (namespace /ws/gate-monitor).
// Không phải DTO nhận request (không cần class-validator) - chỉ định hình dữ liệu emit ra
// socket, dùng chung giữa backend (feature/gate-monitor.gateway.ts) và tài liệu cho frontend.

import { CheckoutPaymentMethod } from '../util/vehicle-checkin.constants';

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
  cardUid: string | null;
  outcome: GateEntryAttemptOutcome;
  // Số lần AI thất bại liên tiếp tính đến thời điểm này (0 khi outcome = MATCHED).
  attemptCount: number;
  detectedPlate: string | null;
  entryImage: string | null;
  // true khi đã đủ 3 lần thất bại liên tiếp - màn giám sát bật cảnh báo + cho phép khẩn cấp.
  requiresEmergency: boolean;
  cardOwner: GateMonitorCardOwner | null;
  session?: GateEntryAttemptSessionInfo;
  // Chưa dùng ở frontend v1 (chỉ có đúng 1 gate thật) - để sẵn cho lúc cần room WebSocket theo
  // từng gate khi có gate thứ 2.
  gateId?: string;
}

export interface GateExitAttemptSessionInfo {
  id: string | number;
  entryTime: string;
  exitPlate: string;
  exitTime: string;
  feeToBePaid: number | null;
  paymentMethod: CheckoutPaymentMethod;
  paymentTransactionId?: number;
  durationMinutes?: number;
  qrCode?: string;
  referenceCode?: string;
  coveredByPackage?: boolean;
  charge?: {
    baseFee: number;
    overnightPenalty: number;
    isOvernight: boolean;
    total: number;
  };
}

export type GateExitAttemptOutcome =
  | 'PLATE_DETECTED'
  | 'MATCHED'
  | 'AI_LOW_CONFIDENCE'
  | 'PLATE_MISMATCH'
  | 'SESSION_NOT_FOUND';

export interface GateExitAttemptPayload {
  cardUid: string | null;
  outcome: GateExitAttemptOutcome;
  attemptCount: number;
  detectedPlate: string | null;
  exitImage: string | null;
  exitScanId?: string;
  requiresEmergency: boolean;
  cardOwner: GateMonitorCardOwner | null;
  session?: GateExitAttemptSessionInfo;
  gateId?: string;
}
