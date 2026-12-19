import { randomUUID } from 'crypto';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserRole } from '../../auth/util/auth.constants';
import { NotificationRecipientRepository } from '../data-access/notification-recipient.repository';
import { NotificationRepository } from '../data-access/notification.repository';
import { UserFcmTokenRepository } from '../data-access/user-fcm-token.repository';
import { BroadcastNotificationDto } from '../dto/broadcast-notification.dto';
import { ListNotificationsQueryDto } from '../dto/list-notifications-query.dto';
import { NotificationListResponseDto } from '../dto/notification-list-response.dto';
import { RegisterFcmTokenDto } from '../dto/register-fcm-token.dto';
import { toNotificationResponseDto } from '../util/notification.mapper';
import {
  DEFAULT_NOTIFICATION_RETENTION_DAYS,
  NOTIFICATION_BROADCAST_CONCURRENCY,
  NOTIFICATION_MODULE_NAME,
  NotificationDelivery,
  NotificationErrorMessage,
  NotificationType,
} from '../util/notification.constants';
import { FcmService } from './fcm.service';
import { NotificationGateway } from './notification.gateway';

export interface SendNotificationParams {
  userId: number;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, string>;
  /** Mặc định PUSH */
  delivery?: NotificationDelivery;
}

export interface SendToRoleParams {
  /** Bỏ trống để gửi cho toàn bộ người dùng đang hoạt động. */
  role?: UserRole;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, string>;
  /** Mặc định PUSH */
  delivery?: NotificationDelivery;
}

export interface MarkReadResult {
  updatedCount: number;
  unreadCount: number;
}

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly notificationRepository: NotificationRepository,
    private readonly userFcmTokenRepository: UserFcmTokenRepository,
    private readonly recipientRepository: NotificationRecipientRepository,
    private readonly fcmService: FcmService,
    private readonly notificationGateway: NotificationGateway,
    private readonly configService: ConfigService,
  ) {}

  ping(): { status: string; module: string } {
    return { status: 'ok', module: NOTIFICATION_MODULE_NAME };
  }

  // #region Gửi thông báo
  /**
   * Gửi thông báo cho 1 user qua cả 3 kênh: lưu DB (in-app), push FCM, phát WebSocket.
   *
   * Hai nhánh chạy song song bằng Promise.allSettled nên một kênh lỗi (FCM timeout, DB nghẽn)
   * không kéo kênh còn lại lỗi theo - hàm này không bao giờ throw, module gọi không cần try/catch.
   * WebSocket nằm cùng nhánh với DB vì payload của nó chính là dòng vừa lưu + badge chưa đọc,
   * nhưng được bọc try/catch riêng để socket lỗi không làm mất bản ghi in-app.
   */
  async send(params: SendNotificationParams): Promise<void> {
    const delivery = params.delivery ?? NotificationDelivery.PUSH;
    if (delivery === NotificationDelivery.LIVE) {
      await this.emitLive(params);
      return;
    }
    const [inAppResult, pushResult] = await Promise.allSettled([
      this.persistAndBroadcast(params),
      delivery === NotificationDelivery.PUSH
        ? this.pushToDevices(params)
        : Promise.resolve(),
    ]);

    if (inAppResult.status === 'rejected') {
      this.logger.error(
        `Lưu thông báo in-app thất bại: userId=${params.userId}, type=${params.type}, ` +
          `lỗi=${asErrorMessage(inAppResult.reason)}`,
      );
    }
    if (pushResult.status === 'rejected') {
      this.logger.error(
        `Gửi push FCM thất bại: userId=${params.userId}, type=${params.type}, ` +
          `lỗi=${asErrorMessage(pushResult.reason)}`,
      );
    }
  }

  /**
   * Gửi thông báo cho mọi user thuộc 1 vai trò (bỏ trống role = toàn bộ user đang hoạt động).
   * Dùng cho thông báo hệ thống, ví dụ "Bãi xe đóng cửa lúc 22h hôm nay do bảo trì".
   * Trả về số người nhận để endpoint broadcast báo lại cho Admin.
   */
  async sendToRole(params: SendToRoleParams): Promise<number> {
    const { role, ...content } = params;
    const userIds = role
      ? await this.recipientRepository.findIdsByRole(role)
      : await this.recipientRepository.findAllIds();

    for (
      let index = 0;
      index < userIds.length;
      index += NOTIFICATION_BROADCAST_CONCURRENCY
    ) {
      const batch = userIds.slice(
        index,
        index + NOTIFICATION_BROADCAST_CONCURRENCY,
      );
      await Promise.all(
        batch.map((userId) => this.send({ ...content, userId })),
      );
    }

    this.logger.log(
      `Broadcast ${content.type} tới ${userIds.length} user (role=${role ?? 'tất cả'})`,
    );
    return userIds.length;
  }
  // #endregion

  // #region Token thiết bị (FCM)
  /**
   * Đăng ký/cập nhật FCM token của thiết bị đang đăng nhập: token cũ của chính user thì chỉ
   * chạm lastUsedAt (tránh tạo trùng), token đang thuộc user khác thì chuyển chủ (cùng thiết bị
   * đăng nhập tài khoản khác), token mới hoàn toàn thì tạo dòng mới.
   */
  async registerToken(userId: number, dto: RegisterFcmTokenDto): Promise<void> {
    const deviceName = dto.deviceName ?? null;
    const existing = await this.userFcmTokenRepository.findByToken(
      dto.fcmToken,
    );

    if (!existing) {
      await this.userFcmTokenRepository.create({
        userId,
        fcmToken: dto.fcmToken,
        deviceName,
        platform: dto.platform,
        lastUsedAt: new Date(),
      });
      this.logger.log(
        `Đăng ký FCM token mới: userId=${userId}, platform=${dto.platform}`,
      );
      return;
    }

    if (existing.userId !== userId) {
      await this.userFcmTokenRepository.reassignToUser(
        existing.id,
        userId,
        deviceName,
        dto.platform,
      );
      this.logger.log(
        `Chuyển FCM token từ userId=${existing.userId} sang userId=${userId} (cùng thiết bị)`,
      );
      return;
    }

    await this.userFcmTokenRepository.touchLastUsedAt(
      existing.id,
      deviceName,
      dto.platform,
    );
  }

  /** Hủy token khi đăng xuất - thiết bị này không nhận push nữa. */
  async removeToken(userId: number, fcmToken: string): Promise<boolean> {
    const removed = await this.userFcmTokenRepository.deleteByUserAndToken(
      userId,
      fcmToken,
    );
    if (removed) {
      this.logger.log(`Đã hủy 1 FCM token của userId=${userId}`);
    }
    return removed;
  }
  // #endregion

  // #region Hộp thư của tôi
  async listForUser(
    userId: number,
    query: ListNotificationsQueryDto,
  ): Promise<NotificationListResponseDto> {
    const [items, total] = await this.notificationRepository.findPageByUserId(
      userId,
      query.page,
      query.limit,
    );
    const unreadCount = await this.notificationRepository.countUnread(userId);

    return {
      items: items.map(toNotificationResponseDto),
      total,
      page: query.page,
      limit: query.limit,
      unreadCount,
    };
  }

  async markAsRead(userId: number, id: string): Promise<MarkReadResult> {
    const updated = await this.notificationRepository.markAsRead(id, userId);
    if (!updated) {
      // Thông báo của user khác cũng rơi vào nhánh này - trả 404 thay vì 403 để không hé lộ
      // rằng id đó có tồn tại trong hệ thống.
      throw new NotFoundException(
        NotificationErrorMessage.NOTIFICATION_NOT_FOUND,
      );
    }

    return {
      updatedCount: 1,
      unreadCount: await this.notificationRepository.countUnread(userId),
    };
  }

  async markAllAsRead(userId: number): Promise<MarkReadResult> {
    const updatedCount =
      await this.notificationRepository.markAllAsRead(userId);
    return { updatedCount, unreadCount: 0 };
  }
  // #endregion

  // #region Gửi hàng loạt, dọn cũ
  async broadcast(dto: BroadcastNotificationDto): Promise<number> {
    return this.sendToRole({
      role: dto.targetRole,
      type: dto.type ?? NotificationType.SYSTEM_ANNOUNCEMENT,
      title: dto.title,
      body: dto.body,
    });
  }

  get retentionDays(): number {
    return (
      this.configService.get<number>('NOTIFICATION_RETENTION_DAYS') ??
      DEFAULT_NOTIFICATION_RETENTION_DAYS
    );
  }

  async deleteExpired(): Promise<number> {
    const threshold = new Date(
      Date.now() - this.retentionDays * 24 * 60 * 60 * 1000,
    );
    return this.notificationRepository.deleteCreatedBefore(threshold);
  }
  // #endregion

  // #region Lưu, phát WebSocket, đẩy push
  private async persistAndBroadcast(
    params: SendNotificationParams,
  ): Promise<void> {
    const notification = await this.notificationRepository.create({
      userId: params.userId,
      type: params.type,
      title: params.title,
      body: params.body,
      data: params.data ?? null,
      isRead: false,
    });

    try {
      const unreadCount = await this.notificationRepository.countUnread(
        params.userId,
      );
      const receivers = this.notificationGateway.emitNewNotification(
        params.userId,
        toNotificationResponseDto(notification),
        unreadCount,
      );
      this.logger.log(
        `Thông báo ${params.type} đã lưu cho userId=${params.userId} ` +
          `(id=${notification.id}, WebSocket: ${receivers} kết nối)`,
      );
    } catch (error) {
      // Bản ghi in-app đã lưu xong nên không coi đây là lỗi của cả hàm: người dùng vẫn thấy
      // thông báo khi mở lại app, chỉ mất phần cập nhật tức thì.
      this.logger.error(
        `Phát WebSocket thất bại cho userId=${params.userId}: ${asErrorMessage(error)}`,
      );
    }
  }

  /**
   * App đóng thì không làm gì cả (0 truy vấn, 0 push) - mở lại app sẽ tự tải phiên hiện tại.
   * App mở thì phát cùng sự kiện notification:new để app cũ (đã build) vẫn làm mới thẻ xe;
   * dòng này không có trong hộp thư nên isRead = true để không tăng badge.
   */
  private async emitLive(params: SendNotificationParams): Promise<void> {
    if (!this.notificationGateway.isConnected(params.userId)) {
      return;
    }
    try {
      const unreadCount = await this.notificationRepository.countUnread(
        params.userId,
      );
      this.notificationGateway.emitNewNotification(
        params.userId,
        {
          id: `live-${randomUUID()}`,
          type: params.type,
          title: params.title,
          body: params.body,
          data: params.data ?? null,
          isRead: true,
          createdAt: new Date(),
        },
        unreadCount,
      );
    } catch (error) {
      this.logger.error(
        `Phát WebSocket thất bại cho userId=${params.userId}: ${asErrorMessage(error)}`,
      );
    }
  }

  private async pushToDevices(params: SendNotificationParams): Promise<void> {
    const tokens = await this.userFcmTokenRepository.findAllByUserId(
      params.userId,
    );
    await this.fcmService.sendToTokens({
      userId: params.userId,
      tokens: tokens.map((token) => token.fcmToken),
      title: params.title,
      body: params.body,
      // FCM data payload chỉ nhận string - thêm `type` để client điều hướng được ngay từ push
      // mà không cần gọi lại API.
      data: { type: params.type, ...(params.data ?? {}) },
    });
  }
  // #endregion
}

function asErrorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}
