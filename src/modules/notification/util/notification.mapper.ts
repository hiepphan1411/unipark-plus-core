import { Notification } from '../data-access/notification.entity';
import { NotificationResponseDto } from '../dto/notification-response.dto';

export function toNotificationResponseDto(
  notification: Notification,
): NotificationResponseDto {
  return {
    id: notification.id,
    type: notification.type,
    title: notification.title,
    body: notification.body,
    data: notification.data ?? null,
    isRead: notification.isRead,
    createdAt: notification.createdAt,
  };
}
