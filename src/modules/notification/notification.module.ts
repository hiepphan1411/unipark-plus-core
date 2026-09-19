import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationController } from './feature/notification.controller';
import { NotificationService } from './feature/notification.service';
import { FcmService } from './feature/fcm.service';
import { NotificationGateway } from './feature/notification.gateway';
import { NotificationCleanupCron } from './feature/notification-cleanup.cron';
import { Notification } from './data-access/notification.entity';
import { UserFcmToken } from './data-access/user-fcm-token.entity';
import { NotificationRepository } from './data-access/notification.repository';
import { UserFcmTokenRepository } from './data-access/user-fcm-token.repository';
import { NotificationRecipientRepository } from './data-access/notification-recipient.repository';
import { User } from '../auth/data-access/user.entity';

@Module({
  imports: [
    // User chỉ để đọc danh sách người nhận khi broadcast - đăng ký entity tại đây thay vì import
    // AuthModule, vì AuthModule đã import NotificationModule (hook logout) nên sẽ thành vòng.
    TypeOrmModule.forFeature([Notification, UserFcmToken, User]),
    // register({}) - không đặt secret mặc định, gateway tự truyền JWT_ACCESS_SECRET khi verify
    // (giống PaymentModule), tránh phải export JwtModule từ AuthModule.
    JwtModule.register({}),
  ],
  controllers: [NotificationController],
  providers: [
    NotificationService,
    FcmService,
    NotificationGateway,
    NotificationCleanupCron,
    NotificationRepository,
    UserFcmTokenRepository,
    NotificationRecipientRepository,
  ],
  exports: [NotificationService],
})
export class NotificationModule {}
