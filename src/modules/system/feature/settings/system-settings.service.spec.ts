import { BadRequestException } from '@nestjs/common';
import { SystemSettingsService } from './system-settings.service';
import { SystemSettingRepository } from '../../data-access/system-setting.repository';
import { SystemSetting } from '../../data-access/system-setting.entity';
import { SystemService } from '../system/system.service';

describe('SystemSettingsService', () => {
  let repository: jest.Mocked<
    Pick<SystemSettingRepository, 'findAll' | 'upsertMany'>
  >;
  let systemService: jest.Mocked<Pick<SystemService, 'record'>>;
  let service: SystemSettingsService;

  beforeEach(() => {
    repository = {
      findAll: jest.fn().mockResolvedValue([
        Object.assign(new SystemSetting(), {
          key: 'parking.totalSlots',
          value: 800,
          updatedAt: new Date(),
        }),
      ]),
      upsertMany: jest.fn().mockResolvedValue(undefined),
    };
    systemService = { record: jest.fn().mockResolvedValue(undefined) };
    service = new SystemSettingsService(
      repository as unknown as SystemSettingRepository,
      systemService as unknown as SystemService,
    );
  });

  it('key đã lưu trả giá trị DB, key chưa lưu trả mặc định', async () => {
    await expect(service.getNumber('parking.totalSlots')).resolves.toBe(800);
    await expect(service.getNumber('reputation.initialPoints')).resolves.toBe(
      100,
    );
  });

  it('cập nhật hợp lệ: làm tròn, lưu và ghi nhật ký', async () => {
    await service.update({ 'parking.totalSlots': 600.4 }, 1);

    expect(repository.upsertMany).toHaveBeenCalledWith(
      [{ key: 'parking.totalSlots', value: 600 }],
      1,
    );
    expect(systemService.record).toHaveBeenCalled();
  });

  it.each([
    [{ 'khong.ton.tai': 1 }],
    [{ 'parking.totalSlots': 0 }],
    [{ 'reputation.initialPoints': 5000 }],
  ])('từ chối key lạ hoặc giá trị ngoài khoảng %j', async (values) => {
    await expect(service.update(values, 1)).rejects.toThrow(
      BadRequestException,
    );
    expect(repository.upsertMany).not.toHaveBeenCalled();
  });
});
