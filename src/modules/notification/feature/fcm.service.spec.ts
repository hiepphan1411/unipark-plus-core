import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserFcmTokenRepository } from '../data-access/user-fcm-token.repository';
import { FcmService } from './fcm.service';

const sendEachForMulticast = jest.fn();
const existsSync = jest.fn();

// Không gọi Firebase thật trong unit test: thay firebase-admin bằng app giả trả về messaging mock.
jest.mock('firebase-admin', () => ({
  apps: [],
  credential: { applicationDefault: jest.fn(() => ({})) },
  initializeApp: jest.fn(() => ({
    options: { projectId: 'unipark-plus-test' },
    messaging: () => ({ sendEachForMulticast }),
  })),
}));

jest.mock('node:fs', () => ({
  existsSync: (path: string) => existsSync(path) as boolean,
}));

describe('FcmService', () => {
  let service: FcmService;
  let userFcmTokenRepository: jest.Mocked<
    Pick<UserFcmTokenRepository, 'touchManyByTokens' | 'deleteByTokens'>
  >;

  function createService(credentialsPath: string | undefined): FcmService {
    const configService = {
      get: () => credentialsPath,
    } as unknown as ConfigService;
    return new FcmService(
      configService,
      userFcmTokenRepository as unknown as UserFcmTokenRepository,
    );
  }

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    sendEachForMulticast.mockReset();
    existsSync.mockReset().mockReturnValue(true);

    userFcmTokenRepository = {
      touchManyByTokens: jest.fn(),
      deleteByTokens: jest
        .fn()
        .mockImplementation((tokens: string[]) =>
          Promise.resolve(tokens.length),
        ),
    };

    service = createService('./firebase-service-account.json');
    service.onModuleInit();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('gửi push thành công và cập nhật lastUsedAt của token còn sống', async () => {
    sendEachForMulticast.mockResolvedValue({
      successCount: 2,
      failureCount: 0,
      responses: [
        { success: true, messageId: 'projects/unipark/messages/1' },
        { success: true, messageId: 'projects/unipark/messages/2' },
      ],
    });

    const result = await service.sendToTokens({
      userId: 1,
      tokens: ['token-1', 'token-2'],
      title: 'Xe đã vào bãi',
      body: 'Check-in lúc 08:15',
      data: { type: 'CHECKIN_SUCCESS' },
    });

    expect(result).toEqual({
      sentCount: 2,
      failedCount: 0,
      removedTokenCount: 0,
    });
    expect(sendEachForMulticast).toHaveBeenCalledWith({
      tokens: ['token-1', 'token-2'],
      notification: { title: 'Xe đã vào bãi', body: 'Check-in lúc 08:15' },
      data: { type: 'CHECKIN_SUCCESS' },
      android: {
        priority: 'high',
        notification: { channelId: 'default', sound: 'default' },
      },
      apns: { payload: { aps: { sound: 'default' } } },
    });
    expect(userFcmTokenRepository.touchManyByTokens).toHaveBeenCalledWith([
      'token-1',
      'token-2',
    ]);
    expect(userFcmTokenRepository.deleteByTokens).not.toHaveBeenCalled();
  });

  it('tự xóa token khi Firebase báo registration-token-not-registered', async () => {
    sendEachForMulticast.mockResolvedValue({
      successCount: 1,
      failureCount: 1,
      responses: [
        { success: true, messageId: 'projects/unipark/messages/1' },
        {
          success: false,
          error: {
            code: 'messaging/registration-token-not-registered',
            message: 'Requested entity was not found.',
          },
        },
      ],
    });

    const result = await service.sendToTokens({
      userId: 1,
      tokens: ['token-song', 'token-da-go-app'],
      title: 'Thông báo',
      body: 'Nội dung',
    });

    expect(userFcmTokenRepository.deleteByTokens).toHaveBeenCalledWith([
      'token-da-go-app',
    ]);
    expect(userFcmTokenRepository.touchManyByTokens).toHaveBeenCalledWith([
      'token-song',
    ]);
    expect(result).toEqual({
      sentCount: 1,
      failedCount: 1,
      removedTokenCount: 1,
    });
  });

  it('tự xóa token khi Firebase báo invalid-registration-token', async () => {
    sendEachForMulticast.mockResolvedValue({
      successCount: 0,
      failureCount: 1,
      responses: [
        {
          success: false,
          error: {
            code: 'messaging/invalid-registration-token',
            message: 'Invalid registration token',
          },
        },
      ],
    });

    await service.sendToTokens({
      userId: 1,
      tokens: ['token-sai-dinh-dang'],
      title: 'Thông báo',
      body: 'Nội dung',
    });

    expect(userFcmTokenRepository.deleteByTokens).toHaveBeenCalledWith([
      'token-sai-dinh-dang',
    ]);
  });

  it('giữ token khi lỗi không phải do token (ví dụ FCM lỗi nội bộ)', async () => {
    sendEachForMulticast.mockResolvedValue({
      successCount: 0,
      failureCount: 1,
      responses: [
        {
          success: false,
          error: {
            code: 'messaging/internal-error',
            message: 'Internal server error',
          },
        },
      ],
    });

    const result = await service.sendToTokens({
      userId: 1,
      tokens: ['token-1'],
      title: 'Thông báo',
      body: 'Nội dung',
    });

    expect(userFcmTokenRepository.deleteByTokens).not.toHaveBeenCalled();
    expect(result).toEqual({
      sentCount: 0,
      failedCount: 1,
      removedTokenCount: 0,
    });
  });

  it('không gọi Firebase khi user chưa đăng ký thiết bị nào', async () => {
    const result = await service.sendToTokens({
      userId: 1,
      tokens: [],
      title: 'Thông báo',
      body: 'Nội dung',
    });

    expect(sendEachForMulticast).not.toHaveBeenCalled();
    expect(result).toEqual({
      sentCount: 0,
      failedCount: 0,
      removedTokenCount: 0,
    });
  });

  it('thiếu service account JSON thì tắt push, không throw', async () => {
    existsSync.mockReturnValue(false);
    const disabled = createService('./khong-ton-tai.json');
    disabled.onModuleInit();

    expect(disabled.isEnabled).toBe(false);
    await expect(
      disabled.sendToTokens({
        userId: 1,
        tokens: ['token-1'],
        title: 'Thông báo',
        body: 'Nội dung',
      }),
    ).resolves.toEqual({
      sentCount: 0,
      failedCount: 1,
      removedTokenCount: 0,
    });
    expect(sendEachForMulticast).not.toHaveBeenCalled();
  });
});
