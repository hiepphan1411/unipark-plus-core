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

export enum GuardLeaveStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

export enum ReportGranularity {
  DAY = 'day',
  WEEK = 'week',
  MONTH = 'month',
}

/** Số ca tối đa sinh ra từ 1 lần lặp lại hằng tuần - chặn tạo nhầm hàng nghìn dòng */
export const MAX_SHIFT_REPEAT_WEEKS = 26;

/** Bảo vệ thường đăng nhập trước giờ vào ca để nhận bàn giao */
export const ON_DUTY_LEAD_MINUTES = 30;
export const NEXT_SHIFT_LOOKAHEAD_DAYS = 30;

export const MAX_LEAVE_DAYS = 14;
export const LEAVE_LIST_LIMIT = 200;

export const MAX_AUTO_SCHEDULE_DAYS = 62;
export const MAX_AUTO_SCHEDULE_TEMPLATES = 8;
export const MAX_GUARDS_PER_TEMPLATE = 10;
/** Phương án gửi lại khi áp dụng phải lọt giới hạn 100KB của body JSON */
export const MAX_AUTO_SCHEDULE_SLOTS = 800;
/** Ca xếp tự động ghi chú để admin phân biệt với ca tự xếp tay */
export const AUTO_SHIFT_NOTE = 'Xếp tự động';

// Mặc định theo Bộ luật Lao động 2019: Điều 110 nghỉ 12 giờ trước khi chuyển ca, Điều 105 tối đa
// 48 giờ mỗi tuần, Điều 111 nghỉ ít nhất 1 ngày mỗi tuần nên không làm quá 6 ngày liên tiếp
export const DEFAULT_MIN_REST_HOURS = 12;
export const DEFAULT_MAX_HOURS_PER_WEEK = 48;
export const DEFAULT_MAX_CONSECUTIVE_DAYS = 6;
/** Chia đều khi thiếu người được bỏ trần giờ và ngày liên tiếp, riêng giờ nghỉ không thấp hơn mức này */
export const FAIR_SHARE_MIN_REST_HOURS = 8;
/** Số ca tối đa trong một lần lưu kéo thả */
export const MAX_SHIFT_MOVES = 200;

export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export enum AdminErrorMessage {
  USER_NOT_FOUND = 'Không tìm thấy tài khoản',
  EMAIL_TAKEN = 'Email/tên đăng nhập đã được dùng',
  USER_ID_NUMBER_TAKEN = 'Mã số sinh viên/cán bộ đã thuộc về tài khoản khác',
  CANNOT_LOCK_SELF = 'Không thể tự khóa tài khoản của chính mình',
  VEHICLE_NOT_FOUND = 'Không tìm thấy phương tiện',
  PLATE_TAKEN = 'Biển số đã được đăng ký cho xe khác',
  VEHICLE_IN_LOT = 'Xe đang ở trong bãi - chờ xe ra rồi mới thao tác',
  VEHICLE_SAME_OWNER = 'Xe đã thuộc tài khoản này',
  TRANSFER_TARGET_INACTIVE = 'Tài khoản nhận xe không còn hoạt động',
  PACKAGE_NOT_FOUND = 'Không tìm thấy gói dịch vụ',
  PACKAGE_IN_USE = 'Gói đã có lịch sử mua hoặc lượt gửi xe - chỉ có thể ẩn để ngừng bán, không xóa được',
  TRANSACTION_NOT_FOUND = 'Không tìm thấy giao dịch',
  SESSION_NOT_FOUND = 'Không tìm thấy phiên gửi xe',
  CARD_NOT_FOUND = 'Không tìm thấy thẻ RFID',
  CARD_OWNED = 'CARD_ALREADY_OWNED',
  CAMERA_NOT_FOUND = 'Không tìm thấy camera',
  CAMERA_CODE_TAKEN = 'Mã camera đã tồn tại',
  CAMERA_IN_USE = 'Camera đã ghi nhận vi phạm trong sổ uy tín - không xóa được, hãy đổi vai trò hoặc IP',
  CAMERA_NO_IP = 'Camera chưa khai báo địa chỉ IP',
  CAMERA_UNREACHABLE = 'Không lấy được ảnh từ camera',
  CAMERA_SCAN_NO_GATEWAY = 'Máy chủ chưa cấu hình camera gateway (CAMERA_PROXY_URL)',
  CAMERA_SCAN_GATEWAY_OUTDATED = 'Camera gateway trên laptop là bản cũ, hãy tắt rồi chạy lại npm run camera:gateway',
  CAMERA_SCAN_UNREACHABLE = 'Không quét được thiết bị, kiểm tra camera gateway và ngrok trên laptop',
  CAMERA_SCAN_HOTSPOT_OFF = 'Mobile Hotspot trên laptop đang tắt, hãy bật rồi quét lại',
  ROI_INVALID = 'Vùng ROI phải là đa giác 3-20 điểm, toạ độ trong khoảng 0-1',
  SHIFT_NOT_FOUND = 'Không tìm thấy ca trực',
  SHIFT_NOT_GUARD = 'Chỉ xếp ca cho tài khoản Bảo vệ',
  SHIFT_TIME_INVALID = 'Giờ kết thúc phải khác giờ bắt đầu',
  SHIFT_OVERLAP = 'Ca trực bị trùng giờ với ca khác của cùng bảo vệ',
  SHIFT_ON_LEAVE = 'Bảo vệ có đơn nghỉ đã duyệt trong ngày này',
  SHIFT_MOVE_STARTED = 'Chỉ đổi được ca chưa bắt đầu, sang thời điểm chưa qua',
  SHIFT_MOVE_DUPLICATE = 'Một ca không thể đổi hai lần trong cùng lần lưu',
  LEAVE_NOT_FOUND = 'Không tìm thấy đơn xin nghỉ',
  LEAVE_RANGE_INVALID = 'Ngày nghỉ phải từ hôm nay trở đi và dài tối đa 14 ngày',
  LEAVE_OVERLAP = 'Đã có đơn xin nghỉ trùng khoảng thời gian này',
  LEAVE_NOT_PENDING = 'Chỉ hủy được đơn đang chờ duyệt',
  LEAVE_ALREADY_REVIEWED = 'Đơn đã được xử lý trước đó - hãy tải lại danh sách',
  RANGE_INVALID = 'Khoảng thời gian không hợp lệ (tối đa 366 ngày)',
  AUTO_RANGE_INVALID = 'Kỳ xếp lịch phải bắt đầu từ hôm nay và dài tối đa 62 ngày',
  AUTO_TOO_MANY_SLOTS = 'Kỳ xếp quá lớn (tối đa 800 lượt ca) - hãy rút ngắn kỳ hoặc giảm số người mỗi ca',
  AUTO_NO_GUARD = 'Chưa chọn bảo vệ nào đang hoạt động để xếp ca',
  AUTO_GUARD_INVALID = 'Có ca được xếp cho tài khoản không phải bảo vệ đang hoạt động',
  AUTO_SHIFT_INVALID = 'Có ca nằm ngoài kỳ xếp hoặc đã qua giờ bắt đầu - hãy chạy lại',
}
