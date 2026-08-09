import {
  NotificationChannel,
  NotificationStatus,
} from '../util/notification.constants';

export class NotificationResponseDto {
  id!: string;
  recipientId!: string;
  channel!: NotificationChannel;
  message!: string;
  status!: NotificationStatus;
}
