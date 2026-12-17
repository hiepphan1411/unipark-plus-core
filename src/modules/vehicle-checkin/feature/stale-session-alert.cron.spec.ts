import { Logger } from '@nestjs/common';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { NotificationService } from '../../notification/feature/notification.service';
import { ParkingSession } from '../data-access/parking-session.entity';
import { UserRole } from '../../auth/util/auth.constants';
import { StaleSessionAlertCron } from './stale-session-alert.cron';

describe('StaleSessionAlertCron', () => {
  const now = new Date('2026-12-20T01:00:00Z');
  let repository: jest.Mocked<
    Pick<VehicleCheckinRepository, 'findSessionsOpenBefore'>
  >;
  let notifications: { sendToRole: jest.Mock; send: jest.Mock };
  let cron: StaleSessionAlertCron;

  const session = (overrides: Partial<ParkingSession>) =>
    Object.assign(new ParkingSession(), {
      id: 's1',
      entryPlate: '59F112345',
      entryTime: new Date('2026-12-15T01:00:00Z'),
      userId: 42,
      ...overrides,
    });

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    repository = { findSessionsOpenBefore: jest.fn().mockResolvedValue([]) };
    notifications = {
      sendToRole: jest.fn().mockResolvedValue(1),
      send: jest.fn().mockResolvedValue(undefined),
    };
    cron = new StaleSessionAlertCron(
      repository as unknown as VehicleCheckinRepository,
      notifications as unknown as NotificationService,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('không có xe quá hạn: không gửi gì', async () => {
    await expect(cron.handleAlert(now)).resolves.toBe(0);
    expect(repository.findSessionsOpenBefore).toHaveBeenCalledWith(
      new Date('2026-12-17T01:00:00Z'),
      200,
    );
    expect(notifications.sendToRole).not.toHaveBeenCalled();
  });

  it('có xe quá 3 ngày: tóm tắt cho admin, nhắc chủ xe có tài khoản, khách vãng lai thì bỏ qua', async () => {
    repository.findSessionsOpenBefore.mockResolvedValue([
      session({}),
      session({ id: 's2', entryPlate: '51H99999', userId: null }),
    ]);

    await expect(cron.handleAlert(now)).resolves.toBe(2);

    expect(notifications.sendToRole).toHaveBeenCalledWith(
      expect.objectContaining({
        role: UserRole.ADMIN,
        body: expect.stringContaining('59F112345 (5 ngày)'),
      }),
    );
    expect(notifications.send).toHaveBeenCalledTimes(1);
    expect(notifications.send).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 42 }),
    );
  });

  it('lỗi DB: ghi log, không ném ra ngoài làm hỏng scheduler', async () => {
    repository.findSessionsOpenBefore.mockRejectedValue(new Error('down'));
    await expect(cron.handleAlert(now)).resolves.toBe(0);
  });
});
