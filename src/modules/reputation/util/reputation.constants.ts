export const REPUTATION_MODULE_NAME = 'reputation';

export enum ReputationEventType {
  VIOLATION_MINOR = 'VIOLATION_MINOR',
  VIOLATION_MODERATE = 'VIOLATION_MODERATE',
  VIOLATION_SEVERE = 'VIOLATION_SEVERE',
  FRAUD_SUSPECTED = 'FRAUD_SUSPECTED',
  CHECKIN_CLEAN = 'CHECKIN_CLEAN',
  COMPLAINT_ACCEPTED = 'COMPLAINT_ACCEPTED',
  OVERNIGHT_STAY = 'OVERNIGHT_STAY',
}

// Nguồn điểm duy nhất - không hardcode điểm ở chỗ khác
export const DIEM_ANH_HUONG: Record<ReputationEventType, number> = {
  VIOLATION_MINOR: -3,
  VIOLATION_MODERATE: -7,
  VIOLATION_SEVERE: -15,
  FRAUD_SUSPECTED: -20,
  CHECKIN_CLEAN: +1,
  COMPLAINT_ACCEPTED: 0, // điểm bù tính động = số điểm thực tế đã trừ ở sự kiện gốc
  OVERNIGHT_STAY: -3,
};

export const NHAN_SU_KIEN: Record<ReputationEventType, string> = {
  VIOLATION_MINOR: 'Vi phạm mức 1 (nhẹ)',
  VIOLATION_MODERATE: 'Vi phạm mức 2 (trung bình)',
  VIOLATION_SEVERE: 'Vi phạm mức 3 (nghiêm trọng)',
  FRAUD_SUSPECTED: 'Nghi vấn gian lận',
  CHECKIN_CLEAN: 'Gửi xe đúng quy định',
  COMPLAINT_ACCEPTED: 'Hoàn điểm do khiếu nại được chấp nhận',
  OVERNIGHT_STAY: 'Gửi xe qua đêm',
};

export const VIOLATION_EVENT_TYPES: readonly ReputationEventType[] = [
  ReputationEventType.VIOLATION_MINOR,
  ReputationEventType.VIOLATION_MODERATE,
  ReputationEventType.VIOLATION_SEVERE,
];

// Loại sự kiện bắt buộc có ghiChu
export const EVENT_TYPES_REQUIRING_NOTE: readonly ReputationEventType[] = [
  ReputationEventType.FRAUD_SUSPECTED,
  ReputationEventType.COMPLAINT_ACCEPTED,
];

export const VIOLATION_LEVEL_TO_EVENT: Record<1 | 2 | 3, ReputationEventType> =
  {
    1: ReputationEventType.VIOLATION_MINOR,
    2: ReputationEventType.VIOLATION_MODERATE,
    3: ReputationEventType.VIOLATION_SEVERE,
  };

export const DIEM_UY_TIN_KHOI_TAO = 100;
export const DIEM_UY_TIN_TOI_THIEU = 0;

export enum ReputationStatusLabel {
  XUAT_SAC = 'Xuất sắc',
  TOT = 'Tốt',
  CAN_CAI_THIEN = 'Cần cải thiện',
  CANH_BAO = 'Cảnh báo',
  HAN_CHE = 'Hạn chế',
}

export enum ReputationTier {
  EXCELLENT = 'EXCELLENT',
  GOOD = 'GOOD',
  IMPROVEMENT = 'IMPROVEMENT',
  WARNING = 'WARNING',
  RESTRICTED = 'RESTRICTED',
}

export const TIER_LABEL: Record<ReputationTier, ReputationStatusLabel> = {
  EXCELLENT: ReputationStatusLabel.XUAT_SAC,
  GOOD: ReputationStatusLabel.TOT,
  IMPROVEMENT: ReputationStatusLabel.CAN_CAI_THIEN,
  WARNING: ReputationStatusLabel.CANH_BAO,
  RESTRICTED: ReputationStatusLabel.HAN_CHE,
};

// Xét từ cao xuống thấp, gặp ngưỡng đầu tiên thỏa thì dừng
export const NGUONG_NHAN_UY_TIN: readonly {
  min: number;
  label: ReputationStatusLabel;
}[] = [
  { min: 90, label: ReputationStatusLabel.XUAT_SAC },
  { min: 70, label: ReputationStatusLabel.TOT },
  { min: 50, label: ReputationStatusLabel.CAN_CAI_THIEN },
  { min: 30, label: ReputationStatusLabel.CANH_BAO },
  { min: Number.NEGATIVE_INFINITY, label: ReputationStatusLabel.HAN_CHE },
];

export const SUMMARY_WINDOW_DAYS = 30;

/**
 * Hạn gửi khiếu nại tính từ lúc bị trừ điểm. Ảnh vào/ra và ảnh vi phạm có hạn lưu (xem các cron
 * dọn ảnh), quá lâu thì không còn bằng chứng để bảo vệ/admin xét lại.
 */
export const COMPLAINT_WINDOW_DAYS = 7;

export enum ComplaintStatus {
  PENDING = 'PENDING',
  ACCEPTED = 'ACCEPTED',
  REJECTED = 'REJECTED',
  ESCALATED = 'ESCALATED',
}

// Phân biệt khiếu nại của người dùng với phiếu chờ bảo vệ duyệt do AI tạo
export enum ComplaintSource {
  USER = 'USER',
  SYSTEM_REVIEW = 'SYSTEM_REVIEW',
}

export enum ComplaintAction {
  ACCEPT = 'ACCEPT',
  REJECT = 'REJECT',
  ESCALATE = 'ESCALATE',
}

export const SYSTEM_REVIEW_REASON =
  'AI phát hiện vi phạm - chờ bảo vệ xác nhận';

export const DEFAULT_REPUTATION_PAGE = 1;
export const DEFAULT_REPUTATION_LIMIT = 20;
export const MAX_REPUTATION_LIMIT = 100;

export const INTERNAL_API_KEY_HEADER = 'x-internal-key';

export const REPUTATION_WS_NAMESPACE = '/ws/reputation';
export const REPUTATION_WS_STAFF_ROOM = 'staff';

// Chỉ room staff - xem ReputationGateway
export const REPUTATION_WS_EVENTS = {
  VIOLATION_NEW: 'violation.new',
  COMPLAINT_NEW: 'complaint.new',
  COMPLAINT_UPDATED: 'complaint.updated',
} as const;

export const REPUTATION_AUDIT_CONTEXT = 'Reputation';

export enum ReputationErrorMessage {
  USER_NOT_FOUND = 'Không tìm thấy người dùng',
  EVENT_NOT_FOUND = 'Không tìm thấy sự kiện uy tín',
  CAMERA_NOT_FOUND = 'Không tìm thấy camera',
  VEHICLE_OWNER_NOT_FOUND = 'Không xác định được chủ xe',
  TARGET_REQUIRED = 'Cần cung cấp userId hoặc vehicleId',
  NOTE_REQUIRED = 'Sự kiện này bắt buộc có ghiChu',
  EVENT_NOT_COMPLAINABLE = 'Chỉ được khiếu nại sự kiện vi phạm (VIOLATION_*)',
  EVENT_NOT_OWNED = 'Không thể khiếu nại sự kiện của người khác',
  ALREADY_COMPLAINED = 'Sự kiện này đã được khiếu nại',
  COMPLAINT_WINDOW_EXPIRED = 'Đã quá 7 ngày kể từ lúc bị trừ điểm - không còn gửi khiếu nại được',
  COMPLAINT_NOT_FOUND = 'Không tìm thấy khiếu nại',
  COMPLAINT_NOT_PENDING = 'Khiếu nại không ở trạng thái chờ xử lý',
  COMPLAINT_NOT_ESCALATED = 'Khiếu nại chưa được leo thang lên Admin',
  ALREADY_REFUNDED = 'Sự kiện gốc đã được hoàn điểm trước đó',
  RESULT_REQUIRED = 'ketQua là bắt buộc khi chấp nhận hoặc từ chối khiếu nại',
  APPEND_ONLY = 'reputation_events là append-only: không được UPDATE/DELETE',
}
