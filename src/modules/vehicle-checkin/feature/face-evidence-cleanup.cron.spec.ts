import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import {
  DEFAULT_FACE_EVIDENCE_RETENTION_DAYS,
  FaceEvidenceCleanupCron,
} from './face-evidence-cleanup.cron';

describe('FaceEvidenceCleanupCron (R2-E3)', () => {
  let repository: jest.Mocked<Pick<VehicleCheckinRepository, 'purgeFaceData'>>;
  let config: { get: jest.Mock };
  let cron: FaceEvidenceCleanupCron;
  let logSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    repository = {
      purgeFaceData: jest.fn().mockResolvedValue({ embeddings: 2, images: 5 }),
    };
    config = { get: jest.fn().mockReturnValue(undefined) };
    cron = new FaceEvidenceCleanupCron(
      repository as unknown as VehicleCheckinRepository,
      config as unknown as ConfigService,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('mặc định giữ ảnh 30 ngày: mốc xoá = now − 30 ngày', async () => {
    const now = new Date('2026-12-03T00:00:00Z');
    await cron.handleCleanup(now);
    expect(DEFAULT_FACE_EVIDENCE_RETENTION_DAYS).toBe(30);
    expect(repository.purgeFaceData).toHaveBeenCalledWith(
      new Date('2026-11-03T00:00:00Z'),
    );
    expect(logSpy).toHaveBeenCalledWith(
      expect.stringContaining('2 phiên đã đóng'),
    );
  });

  it('đọc thời hạn từ FACE_EVIDENCE_RETENTION_DAYS', async () => {
    config.get.mockReturnValue(7);
    const now = new Date('2026-12-10T00:00:00Z');
    await cron.handleCleanup(now);
    expect(repository.purgeFaceData).toHaveBeenCalledWith(
      new Date('2026-12-03T00:00:00Z'),
    );
  });

  it('lỗi CSDL chỉ ghi log, không làm sập tiến trình', async () => {
    repository.purgeFaceData.mockRejectedValue(new Error('DB down'));
    await expect(cron.handleCleanup()).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('DB down'));
  });
});
