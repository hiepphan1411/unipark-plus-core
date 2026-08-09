import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  NotificationLog,
  NotificationLogDocument,
} from './notification-log.schema';

@Injectable()
export class NotificationRepository {
  constructor(
    @InjectModel(NotificationLog.name)
    private readonly notificationLogModel: Model<NotificationLogDocument>,
  ) {}

  create(log: Partial<NotificationLog>): Promise<NotificationLogDocument> {
    return this.notificationLogModel.create(log);
  }

  findByRecipientId(recipientId: string): Promise<NotificationLogDocument[]> {
    return this.notificationLogModel.find({ recipientId }).exec();
  }
}
