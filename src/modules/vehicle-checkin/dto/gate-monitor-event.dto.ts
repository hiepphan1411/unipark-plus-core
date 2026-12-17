// Payload các sự kiện realtime bắn qua GateMonitorGateway (namespace /ws/gate-monitor).
// Không phải DTO nhận request (không cần class-validator) - chỉ định hình dữ liệu emit ra
// socket, dùng chung giữa backend (feature/gate-monitor.gateway.ts) và tài liệu cho frontend.

import { CheckoutPaymentMethod } from '../util/vehicle-checkin.constants';
import type { DevFlowEvent } from './dev-parking-flow.dto';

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
  | 'PLATE_MISMATCH'
  // Chủ thẻ đang có 1 xe khác chưa ra khỏi bãi - từ chối, màn giám sát bật popup cảnh báo.
  | 'ALREADY_PARKED'
  | 'LOW_REPUTATION'
  | 'ACCOUNT_INVALID'
  | 'LOT_FULL';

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
  // Chỉ có khi outcome = ALREADY_PARKED: phiên đang mở khiến lượt vào này bị chặn.
  activeSession?: GateEntryAttemptSessionInfo;
  // CARD = chính thẻ này còn phiên chưa đóng (kể cả phiên của chủ thẻ trước);
  // ACCOUNT = tài khoản chủ thẻ đang có xe khác trong bãi.
  blockedBy?: 'CARD' | 'ACCOUNT';
  // Khi AI thất bại: các biển đã đăng ký của chủ thẻ để bảo vệ chọn nhanh thay vì gõ lại.
  candidatePlates?: string[];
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
  reputationDiscount?: number;
  // Điểm uy tín thay đổi sau lượt ra: âm khi qua đêm, dương khi lượt sạch, null khi không đổi
  reputationPenalty?: {
    points: number;
    pointsBefore: number;
    pointsAfter: number;
  } | null;
}

export type GateExitAttemptOutcome =
  | 'PLATE_DETECTED'
  | 'MATCHED'
  | 'AI_LOW_CONFIDENCE'
  | 'PLATE_MISMATCH'
  | 'SESSION_NOT_FOUND'
  | 'LOW_REPUTATION'
  | 'ACCOUNT_INVALID'
  | 'VEHICLE_HELD';

export interface GateExitAttemptPayload {
  cardUid: string | null;
  outcome: GateExitAttemptOutcome;
  attemptCount: number;
  detectedPlate: string | null;
  exitImage: string | null;
  exitScanId?: string;
  /** Chỉ có khi outcome = VEHICLE_HELD: mã vụ báo mất đang giữ xe */
  lostReportCode?: string;
  requiresEmergency: boolean;
  cardOwner: GateMonitorCardOwner | null;
  session?: GateExitAttemptSessionInfo;
  // Khi AI thất bại: biển lúc vào của phiên đang mở để bảo vệ chọn nhanh thay vì gõ lại.
  candidatePlates?: string[];
  gateId?: string;
}

export type GateDirection = 'entry' | 'exit';

/**
 * 'gate:flow-event' - tiến trình từng bước của 1 lượt quẹt thẻ/xử lý tay ở cổng thật, cùng định
 * dạng sự kiện với trang test luồng (/ws/dev-flow) để web dùng chung bộ vẽ tiến trình. runId đổi
 * = lượt mới, web tự reset timeline của cột tương ứng.
 */
export type GateFlowEventPayload = DevFlowEvent & {
  direction: GateDirection;
  cardUid: string | null;
};

/** 'gate:barrier-closed' - firmware báo barrier đã đóng sau khi xe qua hết (HC-SR04). */
export interface GateBarrierClosedPayload {
  direction: GateDirection;
  sessionId: string;
  closedAt: string;
}
