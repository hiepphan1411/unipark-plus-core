export const DASHBOARD_TIMEZONE = 'Asia/Ho_Chi_Minh';

export const DASHBOARD_RANGE_OPTIONS = [7, 30, 90] as const;
export type DashboardRangeDays = (typeof DASHBOARD_RANGE_OPTIONS)[number];
export const DEFAULT_DASHBOARD_RANGE: DashboardRangeDays = 7;

export const LOW_REPUTATION_LIMIT = 5;
export const RECENT_SESSIONS_LIMIT = 8;
export const PENDING_REVIEWS_LIMIT = 5;

export const MAX_CUSTOM_RANGE_DAYS = 366;
export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export enum DashboardErrorMessage {
  RANGE_INCOMPLETE = 'Cần cả from và to khi chọn khoảng thời gian tùy chỉnh',
  RANGE_INVALID = 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc',
  RANGE_TOO_LONG = 'Khoảng thời gian tối đa 366 ngày',
}
