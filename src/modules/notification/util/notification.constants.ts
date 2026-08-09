export const NOTIFICATION_MODULE_NAME = 'notification';

export enum NotificationChannel {
  PUSH = 'push',
  EMAIL = 'email',
  SMS = 'sms',
}

export enum NotificationStatus {
  PENDING = 'pending',
  SENT = 'sent',
  FAILED = 'failed',
}

export enum NotificationErrorMessage {
  LOG_NOT_FOUND = 'Notification log not found',
}
