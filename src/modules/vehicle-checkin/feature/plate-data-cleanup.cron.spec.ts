import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { PlateDataCleanupCron } from './plate-data-cleanup.cron';

describe('PlateDataCleanupCron', () => {
  let repository: jest.Mocked<Pick<VehicleCheckinRepository, 'purgePlateData'>>;
  let config: { get: jest.Mock };
  let cron: PlateDataCleanupCron;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    repository = {
      purgePlateData: jest.fn().mockResolvedValue({ images: 3, plates: 1 }),
    };
    config = { get: jest.fn().mockReturnValue(undefined) };
    cron = new PlateDataCleanupCron(
      repository as unknown as VehicleCheckinRepository,
      config as unknown as ConfigService,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('mặc định xoá ảnh sau 30 ngày, che biển số khách vãng lai sau 365 ngày', async () => {
    await cron.handleCleanup(new Date('2026-12-31T00:00:00Z'));
    expect(repository.purgePlateData).toHaveBeenCalledWith(
      new Date('2026-12-01T00:00:00Z'),
      new Date('2025-12-31T00:00:00Z'),
    );
  });

  it('đọc thời hạn từ biến môi trường', async () => {
    config.get.mockImplementation((key: string) =>
      key === 'PLATE_IMAGE_RETENTION_DAYS' ? 7 : 30,
    );
    await cron.handleCleanup(new Date('2026-12-31T00:00:00Z'));
    expect(repository.purgePlateData).toHaveBeenCalledWith(
      new Date('2026-12-24T00:00:00Z'),
      new Date('2026-12-01T00:00:00Z'),
    );
  });

  it('lỗi CSDL chỉ ghi log', async () => {
    repository.purgePlateData.mockRejectedValue(new Error('DB down'));
    await expect(cron.handleCleanup()).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('DB down'));
  });
});
