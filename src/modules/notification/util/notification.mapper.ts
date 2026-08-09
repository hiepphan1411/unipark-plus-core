import { NotificationLogDocument } from '../data-access/notification-log.schema';
import { NotificationResponseDto } from '../dto/notification-response.dto';

export function toNotificationResponseDto(
  log: NotificationLogDocument,
): NotificationResponseDto {
  return {
    id: log._id.toString(),
    recipientId: log.recipientId,
    channel: log.channel,
    message: log.message,
    status: log.status,
  };
}
