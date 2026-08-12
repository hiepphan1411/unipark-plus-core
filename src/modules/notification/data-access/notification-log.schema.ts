import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import {
  NotificationChannel,
  NotificationStatus,
} from '../util/notification.constants';

export type NotificationLogDocument = HydratedDocument<NotificationLog>;

@Schema({ timestamps: true, collection: 'notification_logs' })
export class NotificationLog {
  @Prop({ required: true })
  recipientId!: string;

  @Prop({ type: String, required: true, enum: NotificationChannel })
  channel!: NotificationChannel;

  @Prop({ required: true })
  message!: string;

  @Prop({
    type: String,
    required: true,
    enum: NotificationStatus,
    default: NotificationStatus.PENDING,
  })
  status!: NotificationStatus;
}

export const NotificationLogSchema =
  SchemaFactory.createForClass(NotificationLog);
