import { Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserRole } from '../../auth/util/auth.constants';
import { NotificationRecipientRepository } from '../data-access/notification-recipient.repository';
import { NotificationRepository } from '../data-access/notification.repository';
import { UserFcmTokenRepository } from '../data-access/user-fcm-token.repository';
import { Notification } from '../data-access/notification.entity';
import { UserFcmToken } from '../data-access/user-fcm-token.entity';
import {
  DevicePlatform,
  NotificationDelivery,
  NotificationType,
} from '../util/notification.constants';
import { FcmService } from './fcm.service';
import { NotificationGateway } from './notification.gateway';
import { NotificationService } from './notification.service';

function buildNotification(
  overrides: Partial<Notification> = {},
): Notification {
  return Object.assign(new Notification(), {
    id: 'a1b2c3d4-0000-4000-8000-000000000001',
    userId: 1,
    title: 'Xe đã vào bãi',
    body: 'Xe 59F1-987.65 check-in lúc 08:15',
    type: NotificationType.CHECKIN_SUCCESS,
    data: null,
    isRead: false,
    createdAt: new Date('2026-09-19T08:15:00.000Z'),
    ...overrides,
  });
}

function buildFcmToken(overrides: Partial<UserFcmToken> = {}): UserFcmToken {
  return Object.assign(new UserFcmToken(), {
    id: 'ff000000-0000-4000-8000-000000000001',
    userId: 1,
    fcmToken: 'token-device-1',
    deviceName: 'iPhone của Hiệp',
    platform: DevicePlatform.IOS,
    lastUsedAt: new Date('2026-09-19T08:00:00.000Z'),
    createdAt: new Date('2026-09-01T08:00:00.000Z'),
    ...overrides,
  });
}

describe('NotificationService', () => {
  let service: NotificationService;
  let notificationRepository: jest.Mocked<
    Pick<
      NotificationRepository,
      | 'create'
      | 'findPageByUserId'
      | 'countUnread'
      | 'markAsRead'
      | 'markAllAsRead'
      | 'deleteCreatedBefore'
    >
  >;
  let userFcmTokenRepository: jest.Mocked<
    Pick<
      UserFcmTokenRepository,
      | 'findByToken'
      | 'findAllByUserId'
      | 'create'
      | 'reassignToUser'
      | 'touchLastUsedAt'
      | 'deleteByUserAndToken'
    >
  >;
  let recipientRepository: jest.Mocked<
    Pick<NotificationRecipientRepository, 'findIdsByRole' | 'findAllIds'>
  >;
  let fcmService: jest.Mocked<Pick<FcmService, 'sendToTokens'>>;
  let notificationGateway: jest.Mocked<
    Pick<NotificationGateway, 'emitNewNotification' | 'isConnected'>
  >;

  beforeEach(() => {
    // Hàm send() ghi log lỗi thay vì throw - tắt log để output test không lẫn stack trace giả.
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    notificationRepository = {
      create: jest
        .fn()
        .mockImplementation((data: Partial<Notification>) =>
          Promise.resolve(buildNotification(data)),
        ),
      findPageByUserId: jest.fn().mockResolvedValue([[], 0]),
      countUnread: jest.fn().mockResolvedValue(0),
      markAsRead: jest.fn().mockResolvedValue(true),
      markAllAsRead: jest.fn().mockResolvedValue(0),
      deleteCreatedBefore: jest.fn().mockResolvedValue(0),
    };
    userFcmTokenRepository = {
      findByToken: jest.fn().mockResolvedValue(null),
      findAllByUserId: jest.fn().mockResolvedValue([]),
      create: jest.fn(),
      reassignToUser: jest.fn(),
      touchLastUsedAt: jest.fn(),
      deleteByUserAndToken: jest.fn().mockResolvedValue(true),
    };
    recipientRepository = {
      findIdsByRole: jest.fn().mockResolvedValue([]),
      findAllIds: jest.fn().mockResolvedValue([]),
    };
    fcmService = {
      sendToTokens: jest.fn().mockResolvedValue({
        sentCount: 0,
        failedCount: 0,
        removedTokenCount: 0,
      }),
    };
    notificationGateway = {
      emitNewNotification: jest.fn().mockReturnValue(1),
      isConnected: jest.fn().mockReturnValue(true),
    };

    const configService = {
      get: () => 90,
    } as unknown as ConfigService;

    service = new NotificationService(
      notificationRepository as unknown as NotificationRepository,
      userFcmTokenRepository as unknown as UserFcmTokenRepository,
      recipientRepository as unknown as NotificationRecipientRepository,
      fcmService as unknown as FcmService,
      notificationGateway as unknown as NotificationGateway,
      configService,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('send theo mức gửi', () => {
    const checkin = {
      userId: 1,
      type: NotificationType.CHECKIN_SUCCESS,
      title: 'Xe đã vào bãi',
      body: 'Xe 59F1-987.65 đã gửi lúc 08:15.',
    };

    it('INBOX: lưu hộp thư, không đụng tới FCM', async () => {
      await service.send({ ...checkin, delivery: NotificationDelivery.INBOX });

      expect(notificationRepository.create).toHaveBeenCalled();
      expect(userFcmTokenRepository.findAllByUserId).not.toHaveBeenCalled();
      expect(fcmService.sendToTokens).not.toHaveBeenCalled();
    });

    it('LIVE, app đang mở: chỉ phát WebSocket, không lưu, không push', async () => {
      await service.send({ ...checkin, delivery: NotificationDelivery.LIVE });

      expect(notificationGateway.emitNewNotification).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          type: NotificationType.CHECKIN_SUCCESS,
          isRead: true,
        }),
        0,
      );
      expect(notificationRepository.create).not.toHaveBeenCalled();
      expect(fcmService.sendToTokens).not.toHaveBeenCalled();
    });

    it('LIVE, app đóng: không tốn một truy vấn nào', async () => {
      notificationGateway.isConnected.mockReturnValue(false);

      await service.send({ ...checkin, delivery: NotificationDelivery.LIVE });

      expect(notificationRepository.countUnread).not.toHaveBeenCalled();
      expect(notificationGateway.emitNewNotification).not.toHaveBeenCalled();
      expect(notificationRepository.create).not.toHaveBeenCalled();
    });
  });

  describe('send', () => {
    it('lưu DB, đẩy push và phát WebSocket cho user có thiết bị', async () => {
      userFcmTokenRepository.findAllByUserId.mockResolvedValue([
        buildFcmToken(),
        buildFcmToken({ id: 'ff2', fcmToken: 'token-device-2' }),
      ]);
      notificationRepository.countUnread.mockResolvedValue(3);

      await service.send({
        userId: 1,
        type: NotificationType.CHECKOUT_SUCCESS,
        title: 'Xe đã ra khỏi bãi',
        body: 'Phí gửi 5.000đ',
        data: { sessionId: '128' },
      });

      expect(notificationRepository.create).toHaveBeenCalledWith({
        userId: 1,
        type: NotificationType.CHECKOUT_SUCCESS,
        title: 'Xe đã ra khỏi bãi',
        body: 'Phí gửi 5.000đ',
        data: { sessionId: '128' },
        isRead: false,
      });
      expect(fcmService.sendToTokens).toHaveBeenCalledWith({
        userId: 1,
        tokens: ['token-device-1', 'token-device-2'],
        title: 'Xe đã ra khỏi bãi',
        body: 'Phí gửi 5.000đ',
        // `type` được nhồi vào data payload để client điều hướng ngay từ push.
        data: { type: NotificationType.CHECKOUT_SUCCESS, sessionId: '128' },
      });
      expect(notificationGateway.emitNewNotification).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ type: NotificationType.CHECKOUT_SUCCESS }),
        3,
      );
    });

    it('user không có FCM token vẫn lưu DB + phát WebSocket, không throw', async () => {
      userFcmTokenRepository.findAllByUserId.mockResolvedValue([]);

      await expect(
        service.send({
          userId: 7,
          type: NotificationType.PAYMENT_BALANCE_LOW,
          title: 'Số dư thấp',
          body: 'Ví còn 15.000đ',
        }),
      ).resolves.toBeUndefined();

      expect(notificationRepository.create).toHaveBeenCalled();
      expect(notificationGateway.emitNewNotification).toHaveBeenCalled();
      // FcmService tự ghi log "không có FCM token, bỏ qua push" khi danh sách token rỗng.
      expect(fcmService.sendToTokens).toHaveBeenCalledWith(
        expect.objectContaining({ tokens: [] }),
      );
    });

    it('FCM lỗi không làm mất bản ghi in-app', async () => {
      fcmService.sendToTokens.mockRejectedValue(new Error('FCM timeout'));

      await expect(
        service.send({
          userId: 1,
          type: NotificationType.VIOLATION_DETECTED,
          title: 'Phát hiện vi phạm',
          body: 'Đỗ sai vạch',
        }),
      ).resolves.toBeUndefined();

      expect(notificationRepository.create).toHaveBeenCalled();
      expect(notificationGateway.emitNewNotification).toHaveBeenCalled();
    });

    it('DB lỗi không chặn kênh push', async () => {
      notificationRepository.create.mockRejectedValue(new Error('DB down'));
      userFcmTokenRepository.findAllByUserId.mockResolvedValue([
        buildFcmToken(),
      ]);

      await expect(
        service.send({
          userId: 1,
          type: NotificationType.NEW_DEVICE_LOGIN,
          title: 'Đăng nhập thiết bị mới',
          body: 'Chrome trên Windows',
        }),
      ).resolves.toBeUndefined();

      expect(fcmService.sendToTokens).toHaveBeenCalled();
    });

    it('WebSocket lỗi không làm hàm send() thất bại', async () => {
      notificationGateway.emitNewNotification.mockImplementation(() => {
        throw new Error('socket closed');
      });

      await expect(
        service.send({
          userId: 1,
          type: NotificationType.PACKAGE_EXPIRING,
          title: 'Gói sắp hết hạn',
          body: 'Còn 3 ngày',
        }),
      ).resolves.toBeUndefined();

      expect(notificationRepository.create).toHaveBeenCalled();
    });
  });

  describe('sendToRole', () => {
    it('gửi cho từng user thuộc vai trò được chọn', async () => {
      recipientRepository.findIdsByRole.mockResolvedValue([1, 2, 3]);

      const recipientCount = await service.sendToRole({
        role: UserRole.STUDENT,
        type: NotificationType.SYSTEM_ANNOUNCEMENT,
        title: 'Bãi xe đóng cửa sớm',
        body: 'Đóng lúc 22h hôm nay',
      });

      expect(recipientCount).toBe(3);
      expect(recipientRepository.findIdsByRole).toHaveBeenCalledWith(
        UserRole.STUDENT,
      );
      expect(notificationRepository.create).toHaveBeenCalledTimes(3);
    });

    it('bỏ trống role thì gửi cho toàn bộ user đang hoạt động', async () => {
      recipientRepository.findAllIds.mockResolvedValue([5, 6]);

      const recipientCount = await service.broadcast({
        title: 'Bảo trì hệ thống',
        body: 'Từ 22h đến 23h',
      });

      expect(recipientCount).toBe(2);
      expect(recipientRepository.findAllIds).toHaveBeenCalled();
      expect(recipientRepository.findIdsByRole).not.toHaveBeenCalled();
      expect(notificationRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          type: NotificationType.SYSTEM_ANNOUNCEMENT,
        }),
      );
    });
  });

  describe('registerToken', () => {
    it('token mới hoàn toàn thì tạo dòng mới', async () => {
      userFcmTokenRepository.findByToken.mockResolvedValue(null);

      await service.registerToken(1, {
        fcmToken: 'token-device-1',
        deviceName: 'Pixel 8',
        platform: DevicePlatform.ANDROID,
      });

      expect(userFcmTokenRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 1,
          fcmToken: 'token-device-1',
          deviceName: 'Pixel 8',
          platform: DevicePlatform.ANDROID,
        }),
      );
      expect(userFcmTokenRepository.reassignToUser).not.toHaveBeenCalled();
    });

    it('token đã có của chính user thì chỉ cập nhật lastUsedAt, không tạo trùng', async () => {
      userFcmTokenRepository.findByToken.mockResolvedValue(
        buildFcmToken({ id: 'ff1', userId: 1 }),
      );

      await service.registerToken(1, {
        fcmToken: 'token-device-1',
        platform: DevicePlatform.IOS,
      });

      expect(userFcmTokenRepository.touchLastUsedAt).toHaveBeenCalledWith(
        'ff1',
        null,
        DevicePlatform.IOS,
      );
      expect(userFcmTokenRepository.create).not.toHaveBeenCalled();
    });

    it('token đang thuộc user khác thì chuyển sang user mới', async () => {
      userFcmTokenRepository.findByToken.mockResolvedValue(
        buildFcmToken({ id: 'ff1', userId: 9 }),
      );

      await service.registerToken(1, {
        fcmToken: 'token-device-1',
        deviceName: 'Máy dùng chung',
        platform: DevicePlatform.ANDROID,
      });

      expect(userFcmTokenRepository.reassignToUser).toHaveBeenCalledWith(
        'ff1',
        1,
        'Máy dùng chung',
        DevicePlatform.ANDROID,
      );
      expect(userFcmTokenRepository.create).not.toHaveBeenCalled();
    });
  });

  describe('removeToken', () => {
    it('chỉ xóa token thuộc chính user đang đăng nhập', async () => {
      userFcmTokenRepository.deleteByUserAndToken.mockResolvedValue(true);

      await expect(service.removeToken(1, 'token-device-1')).resolves.toBe(
        true,
      );
      expect(userFcmTokenRepository.deleteByUserAndToken).toHaveBeenCalledWith(
        1,
        'token-device-1',
      );
    });

    it('trả false khi token không thuộc user (không xóa của người khác)', async () => {
      userFcmTokenRepository.deleteByUserAndToken.mockResolvedValue(false);

      await expect(service.removeToken(1, 'token-cua-user-khac')).resolves.toBe(
        false,
      );
    });
  });

  describe('listForUser', () => {
    it('phân trang đúng và trả kèm unreadCount', async () => {
      notificationRepository.findPageByUserId.mockResolvedValue([
        [buildNotification(), buildNotification({ id: 'n2', isRead: true })],
        42,
      ]);
      notificationRepository.countUnread.mockResolvedValue(5);

      const result = await service.listForUser(1, { page: 2, limit: 20 });

      expect(notificationRepository.findPageByUserId).toHaveBeenCalledWith(
        1,
        2,
        20,
      );
      expect(result).toEqual(
        expect.objectContaining({
          total: 42,
          page: 2,
          limit: 20,
          unreadCount: 5,
        }),
      );
      expect(result.items).toHaveLength(2);
      // Mapper không được để lọt userId ra ngoài response.
      expect(result.items[0]).not.toHaveProperty('userId');
    });
  });

  describe('markAsRead', () => {
    it('đánh dấu đã đọc và trả badge mới', async () => {
      notificationRepository.markAsRead.mockResolvedValue(true);
      notificationRepository.countUnread.mockResolvedValue(2);

      await expect(service.markAsRead(1, 'notif-1')).resolves.toEqual({
        updatedCount: 1,
        unreadCount: 2,
      });
      expect(notificationRepository.markAsRead).toHaveBeenCalledWith(
        'notif-1',
        1,
      );
    });

    it('thông báo của user khác thì trả 404', async () => {
      notificationRepository.markAsRead.mockResolvedValue(false);

      await expect(
        service.markAsRead(1, 'notif-cua-user-khac'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('markAllAsRead', () => {
    it('unreadCount về 0 sau khi đọc tất cả', async () => {
      notificationRepository.markAllAsRead.mockResolvedValue(4);

      await expect(service.markAllAsRead(1)).resolves.toEqual({
        updatedCount: 4,
        unreadCount: 0,
      });
    });
  });

  describe('deleteExpired', () => {
    it('xóa thông báo cũ hơn NOTIFICATION_RETENTION_DAYS ngày', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-09-19T03:00:00.000Z'));
      notificationRepository.deleteCreatedBefore.mockResolvedValue(12);

      await expect(service.deleteExpired()).resolves.toBe(12);

      const threshold =
        notificationRepository.deleteCreatedBefore.mock.calls[0][0];
      expect(threshold.toISOString()).toBe('2026-06-21T03:00:00.000Z');

      jest.useRealTimers();
    });
  });
});
