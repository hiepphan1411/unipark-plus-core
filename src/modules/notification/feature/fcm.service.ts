import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import * as admin from 'firebase-admin';
import { UserFcmTokenRepository } from '../data-access/user-fcm-token.repository';
import {
  FCM_ANDROID_CHANNEL_ID,
  FCM_INVALID_TOKEN_ERROR_CODES,
} from '../util/notification.constants';

/** FCM chỉ nhận tối đa 500 token mỗi lần multicast - chia lô để không bị SDK từ chối. */
const FCM_MULTICAST_BATCH_SIZE = 500;

export interface FcmPushParams {
  userId: number;
  tokens: string[];
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface FcmPushResult {
  sentCount: number;
  failedCount: number;
  /** Số token bị xóa vì Firebase báo đã vô hiệu (app bị gỡ, token hết hạn). */
  removedTokenCount: number;
}

/**
 * Điểm duy nhất giao tiếp với Firebase Admin SDK (FCM HTTP v1). NotificationService gọi service
 * này chứ không gọi `firebase-admin` trực tiếp - nhờ vậy test chỉ cần mock FcmService.
 *
 * SDK tự đọc service account JSON theo biến môi trường GOOGLE_APPLICATION_CREDENTIALS
 * (xem firebase-fcm-setup-guide.md). Thiếu file cấu hình thì service chạy ở chế độ tắt push:
 * ghi log cảnh báo một lần và bỏ qua, để môi trường dev/CI không có key vẫn khởi động được.
 */
@Injectable()
export class FcmService implements OnModuleInit {
  private readonly logger = new Logger(FcmService.name);
  private messaging: admin.messaging.Messaging | null = null;

  constructor(
    private readonly configService: ConfigService,
    private readonly userFcmTokenRepository: UserFcmTokenRepository,
  ) {}

  onModuleInit(): void {
    const credentialsPath = this.configService.get<string>(
      'GOOGLE_APPLICATION_CREDENTIALS',
    );

    if (!credentialsPath || !existsSync(resolve(credentialsPath))) {
      this.logger.warn(
        `Không tìm thấy service account JSON tại "${credentialsPath ?? '(chưa cấu hình)'}" - ` +
          'push notification bị tắt, thông báo vẫn lưu DB và phát WebSocket.',
      );
      return;
    }

    try {
      // Nhiều lần khởi tạo cùng app mặc định sẽ throw - dùng lại app đã có (ví dụ khi Nest
      // hot-reload ở chế độ watch).
      const app =
        admin.apps.length > 0 && admin.apps[0]
          ? admin.app()
          : admin.initializeApp({
              credential: admin.credential.applicationDefault(),
            });
      this.messaging = app.messaging();
      // Không log projectId: với applicationDefault() SDK giải credential khi gọi API nên
      // app.options.projectId luôn undefined ở đây - đường dẫn file là thông tin hữu ích hơn khi debug.
      this.logger.log(
        `Firebase Admin SDK đã khởi tạo (credential: ${credentialsPath})`,
      );
    } catch (error) {
      this.logger.error(
        `Khởi tạo Firebase Admin SDK thất bại: ${(error as Error).message}`,
      );
    }
  }

  get isEnabled(): boolean {
    return this.messaging !== null;
  }

  /**
   * Đẩy push tới toàn bộ thiết bị của 1 user. Token nào Firebase báo vô hiệu sẽ bị xóa khỏi
   * user_fcm_tokens ngay tại đây, token gửi thành công thì được cập nhật lastUsedAt.
   */
  async sendToTokens(params: FcmPushParams): Promise<FcmPushResult> {
    const { userId, tokens, title, body, data } = params;

    if (tokens.length === 0) {
      this.logger.log(`User ${userId} không có FCM token, bỏ qua push`);
      return { sentCount: 0, failedCount: 0, removedTokenCount: 0 };
    }

    const messaging = this.messaging;
    if (!messaging) {
      this.logger.warn(
        `Push bị bỏ qua (Firebase chưa cấu hình): userId=${userId}, ${tokens.length} token`,
      );
      return { sentCount: 0, failedCount: tokens.length, removedTokenCount: 0 };
    }

    let sentCount = 0;
    const sentTokens: string[] = [];
    const invalidTokens: string[] = [];
    let failedCount = 0;

    for (const batch of chunk(tokens, FCM_MULTICAST_BATCH_SIZE)) {
      const response = await messaging.sendEachForMulticast({
        tokens: batch,
        notification: { title, body },
        data,
        // priority high: Android giao ngay cả khi máy đang Doze (xe vào/ra cần báo tức thì)
        android: {
          priority: 'high',
          notification: { channelId: FCM_ANDROID_CHANNEL_ID, sound: 'default' },
        },
        apns: { payload: { aps: { sound: 'default' } } },
      });

      response.responses.forEach((result, index) => {
        const token = batch[index];
        if (result.success) {
          sentCount += 1;
          sentTokens.push(token);
          this.logger.log(
            `Push thành công: userId=${userId}, token=${maskToken(token)}, messageId=${result.messageId}`,
          );
          return;
        }

        failedCount += 1;
        const errorCode = result.error?.code ?? 'unknown';
        this.logger.error(
          `Push thất bại: userId=${userId}, token=${maskToken(token)}, code=${errorCode}, ` +
            `message=${result.error?.message ?? 'không có mô tả'}`,
        );
        if (FCM_INVALID_TOKEN_ERROR_CODES.includes(errorCode)) {
          invalidTokens.push(token);
        }
      });
    }

    await this.userFcmTokenRepository.touchManyByTokens(sentTokens);

    let removedTokenCount = 0;
    if (invalidTokens.length > 0) {
      removedTokenCount =
        await this.userFcmTokenRepository.deleteByTokens(invalidTokens);
      this.logger.warn(
        `Đã xóa ${removedTokenCount} FCM token hết hạn của userId=${userId}: ` +
          invalidTokens.map(maskToken).join(', '),
      );
    }

    return { sentCount, failedCount, removedTokenCount };
  }
}

/**
 * Không ghi token đầy đủ vào log: token FCM cho phép gửi push tới thiết bị đó, log lại nguyên
 * văn là rò rỉ. 12 ký tự cuối đủ để đối chiếu với client khi debug.
 */
function maskToken(token: string): string {
  return token.length <= 12 ? token : `...${token.slice(-12)}`;
}

function chunk<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size));
  }
  return batches;
}
