import { IsEnum, IsString } from 'class-validator';
import { NotificationChannel } from '../util/notification.constants';

export class SendNotificationDto {
  @IsString()
  recipientId!: string;

  @IsEnum(NotificationChannel)
  channel!: NotificationChannel;

  @IsString()
  message!: string;
}
