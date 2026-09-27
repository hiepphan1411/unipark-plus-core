export const AUTH_MODULE_NAME = 'auth';

export enum UserRole {
  STUDENT = 'student',
  LECTURER = 'lecturer',
  SECURITY = 'security',
  ADMIN = 'admin',
}

export enum Gender {
  MALE = 'male',
  FEMALE = 'female',
  OTHER = 'other',
}

export enum UserStatus {
  ACTIVE = 'active',
  LOCKED = 'locked',
}

export enum AuthErrorMessage {
  INVALID_CREDENTIALS = 'Invalid email or password',
  EMAIL_ALREADY_REGISTERED = 'Email is already registered',
  USER_NOT_FOUND = 'User not found',
  INVALID_REFRESH_TOKEN = 'Invalid or expired refresh token',
  SESSION_REVOKED = 'Session has been revoked',
  // Giá trị là mã lỗi (không phải câu văn) để client phân biệt được với các lỗi 403 khác
  // và tự hiển thị luồng "gửi lại OTP xác thực email" - theo đúng yêu cầu đặc tả.
  EMAIL_NOT_VERIFIED = 'EMAIL_NOT_VERIFIED',
  // Mã lỗi riêng để client hiện thông báo "tài khoản đã bị khóa" thay vì sai mật khẩu
  ACCOUNT_LOCKED = 'ACCOUNT_LOCKED',
  INVALID_OTP = 'Mã OTP không đúng hoặc đã hết hạn',
  OTP_LOCKED = 'Mã OTP đã bị khóa do nhập sai quá nhiều lần, vui lòng yêu cầu gửi lại',
  INVALID_LOGIN_SESSION = 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ, vui lòng đăng nhập lại',
  CURRENT_PASSWORD_INCORRECT = 'Mật khẩu hiện tại không đúng',
  DEVICE_NOT_FOUND = 'Không tìm thấy thiết bị tin cậy',
  ACCOUNT_REF_EXPIRED = 'Phiên chọn tài khoản đã hết hạn, vui lòng tìm lại tài khoản',
  REGISTRATION_SESSION_EXPIRED = 'Phiên đăng ký đã hết hạn, vui lòng đăng ký lại',
  REGISTRATION_ALREADY_COMPLETED = 'Tài khoản này đã hoàn tất đăng ký, vui lòng đăng nhập',
}

// Tài khoản khởi tạo đăng nhập bằng tên ngắn (master, user) - không có hộp thư để nhận OTP
export function isMailboxLogin(login: string): boolean {
  return login.includes('@');
}

export enum OtpPurpose {
  EMAIL_VERIFICATION = 'EMAIL_VERIFICATION',
  PASSWORD_RESET = 'PASSWORD_RESET',
  NEW_DEVICE_LOGIN = 'NEW_DEVICE_LOGIN',
}

export enum LoginStatus {
  SUCCESS = 'SUCCESS',
  NEW_DEVICE_OTP_REQUIRED = 'NEW_DEVICE_OTP_REQUIRED',
}

export const REFRESH_DENYLIST_KEY_PREFIX = 'refresh_denylist:';
export const USER_TOKEN_VERSION_KEY_PREFIX = 'user_token_version:';
export const LOGIN_SESSION_KEY_PREFIX = 'login_session:';
// Tham chiếu tạm thời tới 1 tài khoản trong luồng quên mật khẩu - client chỉ cầm chuỗi
// ngẫu nhiên này, không bao giờ thấy userId thật.
export const ACCOUNT_REF_KEY_PREFIX = 'account_ref:';
// Vé tạm sau khi xác thực OTP đăng ký, dùng để đặt mật khẩu ở bước kế tiếp.
export const REGISTRATION_TOKEN_KEY_PREFIX = 'registration_token:';

export const USER_TOKEN_VERSION_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;

export const DEFAULT_OTP_EXPIRES_MINUTES = 10;
export const DEFAULT_OTP_MAX_ATTEMPTS = 5;
export const OTP_LENGTH = 6;

// Thời gian sống của account_ref và registration_token (giây).
export const ACCOUNT_REF_TTL_SECONDS = 15 * 60;
export const REGISTRATION_TOKEN_TTL_SECONDS = 15 * 60;
export const OTP_PATTERN = /^\d{6}$/;

const DURATION_UNIT_MS: Record<string, number> = {
  ms: 1,
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
};

export function parseDurationToMs(duration: string): number {
  const match = /^(\d+)(ms|s|m|h|d)$/.exec(duration.trim());
  if (!match) {
    throw new Error(`Invalid duration format: ${duration}`);
  }
  return Number(match[1]) * DURATION_UNIT_MS[match[2]];
}
