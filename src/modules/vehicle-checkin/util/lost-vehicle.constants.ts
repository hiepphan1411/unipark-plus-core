/** Vòng đời một vụ báo mất xe. OPEN và INVESTIGATING là "đang mở" - xe trong bãi bị giữ. */
export enum LostVehicleReportStatus {
  OPEN = 'OPEN',
  INVESTIGATING = 'INVESTIGATING',
  FOUND = 'FOUND',
  CONFIRMED_LOST = 'CONFIRMED_LOST',
  CANCELLED = 'CANCELLED',
}

export const OPEN_LOST_REPORT_STATUSES: readonly LostVehicleReportStatus[] = [
  LostVehicleReportStatus.OPEN,
  LostVehicleReportStatus.INVESTIGATING,
];

export const LOST_REPORT_STATUS_LABELS: Record<
  LostVehicleReportStatus,
  string
> = {
  [LostVehicleReportStatus.OPEN]: 'Mới tiếp nhận',
  [LostVehicleReportStatus.INVESTIGATING]: 'Đang xác minh',
  [LostVehicleReportStatus.FOUND]: 'Đã tìm thấy xe',
  [LostVehicleReportStatus.CONFIRMED_LOST]: 'Xác nhận mất xe',
  [LostVehicleReportStatus.CANCELLED]: 'Đã huỷ',
};

/** Xe ở đâu lúc chủ xe báo - quyết định có giữ xe ở cổng ra hay không. */
export enum LostReportSessionState {
  /** Còn phiên đang gửi: giữ xe, mọi lượt ra bị chặn */
  IN_LOT = 'IN_LOT',
  /** Phiên gần nhất đã đóng: xe đã ra, gắn bằng chứng lượt ra */
  LEFT = 'LEFT',
  NO_SESSION = 'NO_SESSION',
}

export const LOST_REPORT_SESSION_STATE_LABELS: Record<
  LostReportSessionState,
  string
> = {
  [LostReportSessionState.IN_LOT]: 'Xe còn trong bãi, đang giữ ở cổng ra',
  [LostReportSessionState.LEFT]: 'Xe đã ra khỏi bãi trước khi báo',
  [LostReportSessionState.NO_SESSION]: 'Chưa có lượt gửi xe nào',
};

export enum LostVehicleEventAction {
  CREATED = 'CREATED',
  HOLD_PLACED = 'HOLD_PLACED',
  ASSIGNED = 'ASSIGNED',
  NOTE = 'NOTE',
  EXIT_BLOCKED = 'EXIT_BLOCKED',
  FOUND = 'FOUND',
  CONFIRMED_LOST = 'CONFIRMED_LOST',
  CANCELLED = 'CANCELLED',
  HOLD_RELEASED = 'HOLD_RELEASED',
}

export const LOST_EVENT_LABELS: Record<LostVehicleEventAction, string> = {
  [LostVehicleEventAction.CREATED]: 'Tiếp nhận báo mất xe',
  [LostVehicleEventAction.HOLD_PLACED]: 'Giữ xe ở cổng ra',
  [LostVehicleEventAction.ASSIGNED]: 'Bảo vệ nhận xử lý',
  [LostVehicleEventAction.NOTE]: 'Ghi chú xác minh',
  [LostVehicleEventAction.EXIT_BLOCKED]: 'Chặn lượt lấy xe ở cổng ra',
  [LostVehicleEventAction.FOUND]: 'Kết luận: đã tìm thấy xe',
  [LostVehicleEventAction.CONFIRMED_LOST]: 'Kết luận: xác nhận mất xe',
  [LostVehicleEventAction.CANCELLED]: 'Huỷ báo mất',
  [LostVehicleEventAction.HOLD_RELEASED]: 'Thôi giữ xe',
};

/** Ghi chú nội bộ của bảo vệ không hiện cho chủ xe - chủ xe chỉ thấy các mốc trạng thái. */
export const OWNER_HIDDEN_EVENTS: readonly LostVehicleEventAction[] = [
  LostVehicleEventAction.NOTE,
  LostVehicleEventAction.EXIT_BLOCKED,
];

export type LostReportExitChannel =
  'card' | 'phone' | 'manual' | 'emergency' | 'walk-in';

export const LOST_REPORT_EXIT_CHANNEL_LABELS: Record<
  LostReportExitChannel,
  string
> = {
  card: 'quẹt thẻ RFID',
  phone: 'chạm điện thoại',
  manual: 'bảo vệ cho ra bằng tay',
  emergency: 'nút khẩn cấp',
  'walk-in': 'luồng khách vãng lai',
};

export const LOST_REPORT_RESOLUTION_MIN_LENGTH = 10;
export const LOST_REPORT_RECENT_SESSIONS = 5;

export enum LostVehicleErrorMessage {
  VEHICLE_NOT_OWNED = 'Không tìm thấy xe này trong danh sách xe của bạn',
  ALREADY_OPEN = 'Xe này đang có một báo mất chưa xử lý xong',
  REPORT_NOT_FOUND = 'Không tìm thấy báo mất xe',
  REPORT_CLOSED = 'Báo mất xe đã kết thúc, không thay đổi được nữa',
  PLATE_NEVER_SEEN = 'Biển số này chưa từng vào bãi',
  CONFIRM_LOST_ADMIN_ONLY = 'Chỉ quản trị viên được kết luận xác nhận mất xe',
  RESOLUTION_TOO_SHORT = 'Kết luận phải ghi rõ (ít nhất 10 ký tự)',
  VEHICLE_HELD = 'Xe đang có báo mất chưa xử lý xong - không cho ra cho tới khi bảo vệ kết luận báo mất',
}
