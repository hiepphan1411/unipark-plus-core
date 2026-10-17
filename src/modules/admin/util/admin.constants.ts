export const ADMIN_AUDIT_CONTEXT = 'Admin';

export const DEFAULT_ADMIN_PAGE = 1;
export const DEFAULT_ADMIN_LIMIT = 20;
export const MAX_ADMIN_LIMIT = 100;
export const ACCOUNT_SEARCH_LIMIT = 10;
export const MIN_ADMIN_PASSWORD_LENGTH = 8;

export enum RfidCardAction {
  ASSIGN = 'ASSIGN',
  REVOKE = 'REVOKE',
  // Ba thao tác dưới do chủ thẻ tự làm trên app (module rfid-card)
  LOCK = 'LOCK',
  UNLOCK = 'UNLOCK',
  REPORT_LOST = 'REPORT_LOST',
}

export enum ShiftKind {
  REGULAR = 'REGULAR',
  EXTRA = 'EXTRA',
}

export enum ReportGranularity {
  DAY = 'day',
  WEEK = 'week',
  MONTH = 'month',
}

/** Số ca tối đa sinh ra từ 1 lần lặp lại hằng tuần - chặn tạo nhầm hàng nghìn dòng */
export const MAX_SHIFT_REPEAT_WEEKS = 26;

export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export enum AdminErrorMessage {
  USER_NOT_FOUND = 'Không tìm thấy tài khoản',
  EMAIL_TAKEN = 'Email/tên đăng nhập đã được dùng',
  CANNOT_LOCK_SELF = 'Không thể tự khóa tài khoản của chính mình',
  VEHICLE_NOT_FOUND = 'Không tìm thấy phương tiện',
  PLATE_TAKEN = 'Biển số đã được đăng ký cho xe khác',
  PACKAGE_NOT_FOUND = 'Không tìm thấy gói dịch vụ',
  PACKAGE_IN_USE = 'Gói đã phát sinh lượt gửi xe - chỉ có thể ẩn, không xóa được',
  TRANSACTION_NOT_FOUND = 'Không tìm thấy giao dịch',
  SESSION_NOT_FOUND = 'Không tìm thấy phiên gửi xe',
  CARD_NOT_FOUND = 'Không tìm thấy thẻ RFID',
  CARD_OWNED = 'CARD_ALREADY_OWNED',
  CAMERA_NOT_FOUND = 'Không tìm thấy camera',
  CAMERA_CODE_TAKEN = 'Mã camera đã tồn tại',
  CAMERA_IN_USE = 'Camera đã ghi nhận vi phạm trong sổ uy tín - không xóa được, hãy đổi vai trò hoặc IP',
  CAMERA_NO_IP = 'Camera chưa khai báo địa chỉ IP',
  CAMERA_UNREACHABLE = 'Không lấy được ảnh từ camera',
  ROI_INVALID = 'Vùng ROI phải là đa giác 3-20 điểm, toạ độ trong khoảng 0-1',
  SHIFT_NOT_FOUND = 'Không tìm thấy ca trực',
  SHIFT_NOT_GUARD = 'Chỉ xếp ca cho tài khoản Bảo vệ',
  SHIFT_TIME_INVALID = 'Giờ kết thúc phải khác giờ bắt đầu',
  SHIFT_OVERLAP = 'Ca trực bị trùng giờ với ca khác của cùng bảo vệ',
  RANGE_INVALID = 'Khoảng thời gian không hợp lệ (tối đa 366 ngày)',
}
