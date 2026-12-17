/** Khoá advisory của chuỗi băm nhật ký cổng - khác khoá sổ uy tín để hai chuỗi không chờ nhau. */
export const GATE_AUDIT_CHAIN_LOCK_KEY = 7201526002;

export enum GateAuditAction {
  /** Bảo vệ nhập tay biển số trên web cho xe vào */
  MANUAL_CHECKIN = 'MANUAL_CHECKIN',
  /** Bảo vệ nhập tay biển số trên web cho xe ra */
  MANUAL_CHECKOUT = 'MANUAL_CHECKOUT',
  /** Bấm nhanh nút khẩn cấp ở chốt bảo vệ: BE chụp camera, AI đọc biển rồi tự mở */
  EMERGENCY_SCAN_CHECKIN = 'EMERGENCY_SCAN_CHECKIN',
  EMERGENCY_SCAN_CHECKOUT = 'EMERGENCY_SCAN_CHECKOUT',
  /** Barrier mở mà máy chủ không ra lệnh - giữ nút khẩn cấp 3 giây */
  BARRIER_OPENED_LOCALLY = 'BARRIER_OPENED_LOCALLY',
}

export const GATE_AUDIT_ACTION_LABELS: Record<GateAuditAction, string> = {
  [GateAuditAction.MANUAL_CHECKIN]: 'Cho xe vào bằng tay',
  [GateAuditAction.MANUAL_CHECKOUT]: 'Cho xe ra bằng tay',
  [GateAuditAction.EMERGENCY_SCAN_CHECKIN]: 'Nút khẩn cấp cổng vào',
  [GateAuditAction.EMERGENCY_SCAN_CHECKOUT]: 'Nút khẩn cấp cổng ra',
  [GateAuditAction.BARRIER_OPENED_LOCALLY]: 'Barrier mở không qua máy chủ',
};

export enum GateOverrideReason {
  PLATE_UNREADABLE = 'PLATE_UNREADABLE',
  LOST_CARD = 'LOST_CARD',
  CARD_DAMAGED = 'CARD_DAMAGED',
  RESTRICTED_ACCOUNT = 'RESTRICTED_ACCOUNT',
  DEVICE_FAULT = 'DEVICE_FAULT',
  OTHER = 'OTHER',
}

export const GATE_OVERRIDE_REASON_LABELS: Record<GateOverrideReason, string> = {
  [GateOverrideReason.PLATE_UNREADABLE]: 'AI không đọc được biển số',
  [GateOverrideReason.LOST_CARD]: 'Khách mất hoặc quên thẻ',
  [GateOverrideReason.CARD_DAMAGED]: 'Thẻ hỏng, đầu đọc không nhận',
  [GateOverrideReason.RESTRICTED_ACCOUNT]: 'Tài khoản hạng Hạn chế',
  [GateOverrideReason.DEVICE_FAULT]: 'Lỗi thiết bị cổng hoặc camera',
  [GateOverrideReason.OTHER]: 'Lý do khác',
};

/** Giấy tờ bảo vệ đã đối chiếu khi cho xe đã đăng ký ra mà không có thẻ/điện thoại. */
export enum OverrideIdentityProof {
  STUDENT_CARD = 'STUDENT_CARD',
  NATIONAL_ID = 'NATIONAL_ID',
  VEHICLE_REGISTRATION = 'VEHICLE_REGISTRATION',
  OWNER_APP = 'OWNER_APP',
}

export const OVERRIDE_IDENTITY_PROOF_LABELS: Record<
  OverrideIdentityProof,
  string
> = {
  [OverrideIdentityProof.STUDENT_CARD]: 'Thẻ sinh viên hoặc cán bộ',
  [OverrideIdentityProof.NATIONAL_ID]: 'CCCD',
  [OverrideIdentityProof.VEHICLE_REGISTRATION]: 'Giấy đăng ký xe',
  [OverrideIdentityProof.OWNER_APP]: 'Ứng dụng UniPark+ của chủ xe',
};

export const OVERRIDE_NOTE_MIN_LENGTH = 5;

export enum GateAuditErrorMessage {
  NOTE_REQUIRED = 'Lý do "Khác" phải ghi rõ nội dung (ít nhất 5 ký tự)',
  IDENTITY_PROOF_REQUIRED = 'Xe đã đăng ký mà không có thẻ hoặc điện thoại: phải chọn giấy tờ đã đối chiếu với chủ xe',
  OWNER_CARD_LOCKED = 'Chủ xe đang khoá thẻ trên ứng dụng (có thể đã mất thẻ hoặc mất xe) - chỉ quản trị viên được cho xe ra bằng tay',
  ADMIN_NOTE_REQUIRED = 'Chủ xe đang khoá thẻ: quản trị viên phải ghi rõ đã xác minh chủ xe thế nào',
  PLATE_NOT_OWNED_BY_CARD = 'Biển số nhập tay không phải xe đang gửi của chủ thẻ/điện thoại vừa quẹt',
  AUDIT_WRITE_FAILED = 'Không ghi được nhật ký can thiệp - chưa mở barrier, vui lòng thử lại',
}
