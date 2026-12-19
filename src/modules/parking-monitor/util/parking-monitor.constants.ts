export const PARKING_MONITOR_MODULE_NAME = 'parking-monitor';

export enum DetectorMode {
  AUTO = 'auto',
  YOLO = 'yolo',
  // Trừ nền so với ảnh chụp lúc vùng trống - hợp với mô hình thu nhỏ
  BACKGROUND = 'background',
}

export enum ParkingViolationStatus {
  // Đã xác định chủ xe, đang đếm ngược thời gian ân hạn
  WARNED = 'WARNED',
  // Chưa chắc chủ xe là ai - bảo vệ chọn trên web
  PENDING_REVIEW = 'PENDING_REVIEW',
  RESOLVED_BY_USER = 'RESOLVED_BY_USER',
  VEHICLE_LEFT = 'VEHICLE_LEFT',
  PENALIZED = 'PENALIZED',
  DISMISSED = 'DISMISSED',
  // Xe không gắn với tài khoản nào (khách vãng lai) - chỉ ghi nhận cho bảo vệ
  UNIDENTIFIED = 'UNIDENTIFIED',
}

export const OPEN_VIOLATION_STATUSES: readonly ParkingViolationStatus[] = [
  ParkingViolationStatus.WARNED,
  ParkingViolationStatus.PENDING_REVIEW,
];

export enum ViolationReason {
  ANGLE = 'ANGLE',
  LATERAL = 'LATERAL',
  OUTSIDE = 'OUTSIDE',
  TWO_SLOTS = 'TWO_SLOTS',
  AISLE = 'AISLE',
  NO_PARKING = 'NO_PARKING',
}

export const VIOLATION_REASON_LABEL: Record<ViolationReason, string> = {
  ANGLE: 'đậu lệch góc',
  LATERAL: 'đậu lệch khỏi tâm ô',
  OUTSIDE: 'đậu tràn ra ngoài ô',
  TWO_SLOTS: 'chiếm 2 ô',
  AISLE: 'lấn ra lối đi',
  NO_PARKING: 'đậu vào ô cấm',
};

export enum TrackState {
  ARRIVING = 'ARRIVING',
  PARKED_OK = 'PARKED_OK',
  SUSPECTED = 'SUSPECTED',
  CONFIRMED = 'CONFIRMED',
  // Đã trừ điểm hoặc bảo vệ đã bỏ qua - không xét lại tới khi xe rời đi
  CLOSED = 'CLOSED',
}

export enum CellState {
  EMPTY = 'EMPTY',
  OK = 'OK',
  TRACKING = 'TRACKING',
  WARNED = 'WARNED',
  PENDING_REVIEW = 'PENDING_REVIEW',
  PENALIZED = 'PENALIZED',
  DISABLED = 'DISABLED',
}

export enum ReviewAction {
  ASSIGN = 'ASSIGN',
  DISMISS = 'DISMISS',
  PENALIZE = 'PENALIZE',
}

export interface MonitorRules {
  angleToleranceDeg: number;
  lateralTolerance: number;
  outsideTolerance: number;
  pdiLevel2: number;
  pdiLevel3: number;
  twoSlotRatio: number;
  aisleTolerance: number;
  settleSeconds: number;
  confirmM: number;
  confirmN: number;
  minResultant: number;
  graceSeconds: number;
  reminderBeforeSeconds: number;
  sampleIntervalSeconds: number;
  fastIntervalSeconds: number;
  idleIntervalSeconds: number;
  identifyMinScore: number;
  identifyMargin: number;
  forcedOverlap: number;
  driftShiftPx: number;
  driftCheckMinutes: number;
  recidivismCount: number;
}

// Mặc định theo plant.md mục 12 - nhà xe ghi đè bằng default_rules, vùng ghi đè bằng rules
export const DEFAULT_MONITOR_RULES: MonitorRules = {
  angleToleranceDeg: 15,
  lateralTolerance: 0.35,
  outsideTolerance: 0.2,
  pdiLevel2: 1.6,
  pdiLevel3: 2.5,
  twoSlotRatio: 0.35,
  aisleTolerance: 0.15,
  settleSeconds: 60,
  confirmM: 4,
  confirmN: 6,
  minResultant: 0.9,
  graceSeconds: 300,
  reminderBeforeSeconds: 60,
  sampleIntervalSeconds: 10,
  fastIntervalSeconds: 5,
  idleIntervalSeconds: 60,
  identifyMinScore: 0.75,
  identifyMargin: 0.15,
  forcedOverlap: 0.25,
  driftShiftPx: 8,
  driftCheckMinutes: 30,
  recidivismCount: 3,
};

export const DEFAULT_VEHICLE_LENGTH_CM = 190;
export const DEFAULT_VEHICLE_WIDTH_CM = 70;
export const MAX_GRID_ROWS = 6;
export const MAX_GRID_COLS = 40;

// Theo dõi xe giữa các lần chụp
export const TRACK_MAX_MISSED = 3;
export const TRACK_MAX_SAMPLES = 24;
// Dịch quá tỉ lệ chiều dài xe / xoay quá số độ này giữa 2 lần chụp thì coi là xe còn đang di chuyển
export const TRACK_MOVE_RATIO = 0.08;
export const TRACK_MOVE_DEG = 4;
// Không có chuyển động trong khoảng này thì giãn nhịp chụp sang idleIntervalSeconds
export const MOTION_RECENT_MS = 2 * 60 * 1000;
// Lần chụp kỹ để đọc biển số khi xác nhận vi phạm
export const PLATE_CAPTURE_SHOTS = 3;
export const PLATE_CAPTURE_GAP_MS = 700;
// Số ngày xét tái phạm / số lần tự khắc phục trong 7 ngày thì rút ngắn ân hạn
export const RECIDIVISM_WINDOW_DAYS = 30;
export const LENIENCY_WINDOW_DAYS = 7;
export const LENIENCY_RESOLVED_LIMIT = 3;
// Người dùng bấm "Tôi đã chỉnh lại" tối đa 1 lần / khoảng này
export const RECHECK_COOLDOWN_SECONDS = 30;
// Hết hạn mà camera không chụp được quá lâu thì bỏ vi phạm (không đủ bằng chứng)
export const STALE_DEADLINE_MS = 15 * 60 * 1000;
// Cả hàng cùng lệch 1 hướng: ít nhất từng ấy xe và tỉ lệ này lệch quá ngưỡng
export const CONSENSUS_MIN_VEHICLES = 3;
export const CONSENSUS_SHARE = 0.7;
export const MAX_CONCURRENT_ZONE_RUNS = 2;
export const ZONE_CACHE_TTL_MS = 30 * 1000;

export const SURVEILLANCE_MQTT_TOPICS = {
  MOTION: 'unipark/surveillance/+/motion',
  HEARTBEAT: 'unipark/surveillance/+/heartbeat',
  STATUS: 'unipark/surveillance/+/status',
  command: (cameraCode: string): string =>
    `unipark/surveillance/${cameraCode}/cmd`,
} as const;
// Không nhận heartbeat quá khoảng này thì coi camera mất kết nối
export const CAMERA_HEARTBEAT_TTL_SECONDS = 90;

export const PARKING_MONITOR_WS_NAMESPACE = '/ws/parking-monitor';
export const PARKING_MONITOR_WS_STAFF_ROOM = 'staff';
export const PARKING_MONITOR_WS_EVENTS = {
  ZONE_SNAPSHOT: 'zone.snapshot',
  VIOLATION_UPDATED: 'violation.updated',
  ZONE_ALERT: 'zone.alert',
} as const;

export const PARKING_MONITOR_REDIS_KEYS = {
  tracks: (zoneId: string) => `pm:zone:${zoneId}:tracks`,
  snapshot: (zoneId: string) => `pm:zone:${zoneId}:snapshot`,
  paused: (zoneId: string) => `pm:zone:${zoneId}:paused`,
  driftCheckedAt: (zoneId: string) => `pm:zone:${zoneId}:drift-at`,
  heartbeat: (cameraCode: string) => `pm:cam:${cameraCode}:hb`,
  recheck: (violationId: string) => `pm:violation:${violationId}:recheck`,
} as const;
export const ZONE_STATE_TTL_SECONDS = 24 * 60 * 60;

export const AUTO_PENALTY_TAG = 'PARKING_AUTO_PENALTY';

export const PARKING_MONITOR_AUDIT_CONTEXT = 'ParkingMonitor';

export enum ParkingMonitorErrorMessage {
  AREA_NOT_FOUND = 'Không tìm thấy nhà xe',
  AREA_CODE_TAKEN = 'Mã nhà xe đã tồn tại',
  AREA_HAS_ZONES = 'Nhà xe còn vùng giám sát - xoá các vùng trước',
  ZONE_NOT_FOUND = 'Không tìm thấy vùng giám sát',
  ZONE_CODE_TAKEN = 'Mã vùng đã tồn tại trong nhà xe này',
  ZONE_HAS_VIOLATIONS = 'Vùng đã ghi nhận vi phạm - chỉ tắt giám sát được, không xoá được',
  ZONE_NOT_CALIBRATED = 'Vùng chưa hiệu chỉnh 4 góc trên ảnh',
  CAMERA_NOT_FOUND = 'Không tìm thấy camera',
  CAMERA_NOT_SURVEILLANCE = 'Camera phải có vai trò giám sát (surveillance)',
  CAMERA_IN_USE = 'Camera đã gắn cho vùng giám sát khác',
  CAMERA_NO_URL = 'Camera chưa có URL chụp ảnh',
  CAMERA_UNREACHABLE = 'Không lấy được ảnh từ camera',
  AI_UNAVAILABLE = 'AI service không phản hồi',
  GRID_INVALID = 'Lưới ô không hợp lệ',
  QUAD_INVALID = 'Cần đúng 4 góc, toạ độ chuẩn hoá 0..1',
  NO_DRIFT_SUGGESTION = 'Chưa có đề xuất hiệu chỉnh - chạy kiểm tra xê dịch trước',
  VIOLATION_NOT_FOUND = 'Không tìm thấy vi phạm đậu xe',
  VIOLATION_NOT_OPEN = 'Vi phạm đã kết thúc, không thao tác được nữa',
  VIOLATION_NOT_REVIEWABLE = 'Chỉ duyệt được vi phạm đang chờ bảo vệ xác định chủ xe',
  VIOLATION_NOT_FINALIZED = 'Vi phạm chưa hết thời gian chỉnh xe hoặc chưa rõ chủ xe, chưa trừ điểm được',
  VIOLATION_IN_REVIEW = 'Bảo vệ khác vừa xử lý vi phạm này, tải lại để xem kết quả',
  OWNER_REQUIRED = 'Cần chọn phiên gửi xe hoặc người dùng',
  SESSION_NOT_FOUND = 'Không tìm thấy phiên gửi xe',
  SESSION_WITHOUT_USER = 'Phiên gửi xe không gắn tài khoản (khách vãng lai)',
  RECHECK_TOO_SOON = 'Vừa kiểm tra xong, thử lại sau ít giây',
}
