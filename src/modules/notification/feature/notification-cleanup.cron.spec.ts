import { Logger } from '@nestjs/common';
import { NotificationCleanupCron } from './notification-cleanup.cron';
import { NotificationService } from './notification.service';

describe('NotificationCleanupCron', () => {
  let cron: NotificationCleanupCron;
  let notificationService: jest.Mocked<
    Pick<NotificationService, 'deleteExpired'>
  > & { retentionDays: number };
  let logSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    notificationService = {
      retentionDays: 90,
      deleteExpired: jest.fn().mockResolvedValue(12),
    };
    cron = new NotificationCleanupCron(
      notificationService as unknown as NotificationService,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('xóa thông báo cũ và ghi log số dòng đã xóa', async () => {
    await cron.handleCleanup();

    expect(notificationService.deleteExpired).toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledWith('Đã xóa 12 thông báo cũ hơn 90 ngày');
  });

  it('lỗi khi dọn chỉ được ghi log, không làm sập tiến trình', async () => {
    notificationService.deleteExpired.mockRejectedValue(new Error('DB down'));

    await expect(cron.handleCleanup()).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('DB down'));
  });
});
