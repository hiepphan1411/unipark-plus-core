import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { NotificationController } from './feature/notification.controller';
import { NotificationService } from './feature/notification.service';
import {
  NotificationLog,
  NotificationLogSchema,
} from './data-access/notification-log.schema';
import { NotificationRepository } from './data-access/notification.repository';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: NotificationLog.name, schema: NotificationLogSchema },
    ]),
  ],
  controllers: [NotificationController],
  providers: [NotificationService, NotificationRepository],
  exports: [NotificationService],
})
export class NotificationModule {}
