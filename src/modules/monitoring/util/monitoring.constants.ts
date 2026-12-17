export const SYSTEM_HEALTH_LOG_CONTEXT = 'SystemHealth';

/** Bộ điều khiển cổng (ESP32 DevKit) publish retained "online", LWT "offline" (firmware v9). */
export const GATE_CONTROLLER_STATUS_TOPIC =
  'unipark/device/gate-controller/status';

/** Lỗi phải lặp lại chừng này lần (mỗi phút một lần) mới báo - tránh báo nhầm khi chập chờn. */
export const FAILURES_BEFORE_ALERT = 2;
export const CHECK_TIMEOUT_MS = 5_000;
export const SLOW_RESPONSE_MS = 1_000;

export const DISK_WARN_FREE_RATIO = 0.15;
export const DISK_DOWN_FREE_RATIO = 0.05;
export const MEMORY_WARN_FREE_RATIO = 0.1;

/** Backup chạy 02:00 mỗi đêm (deploy/DATA.md) - quá 30 giờ không có bản mới là lỡ một đêm. */
export const BACKUP_LOG = '/var/log/unipark-backup.log';
export const BACKUP_MAX_AGE_HOURS = 30;

export const MAX_RECENT_EVENTS = 50;

export type HealthState = 'up' | 'degraded' | 'down' | 'unknown';

export const HEALTH_STATE_LABELS: Record<HealthState, string> = {
  up: 'Hoạt động',
  degraded: 'Cần chú ý',
  down: 'Ngừng hoạt động',
  unknown: 'Chưa rõ',
};
