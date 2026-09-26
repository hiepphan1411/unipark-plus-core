import { SystemService } from './system.service';
import { SystemLogRepository } from '../../data-access/system-log.repository';
import { SystemLogEntity } from '../../data-access/system-log.entity';

describe('SystemService', () => {
  let service: SystemService;
  let repository: jest.Mocked<Pick<SystemLogRepository, 'findAll' | 'save'>>;

  beforeEach(() => {
    repository = {
      findAll: jest.fn().mockResolvedValue([]),
      save: jest.fn((log: SystemLogEntity) => Promise.resolve(log)),
    };
    service = new SystemService(repository as unknown as SystemLogRepository);
  });

  it('record ghi log với level mặc định INFO', async () => {
    await service.record({ context: 'Reputation', message: 'x', userId: 5 });

    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'INFO',
        context: 'Reputation',
        message: 'x',
        userId: 5,
      }),
    );
  });

  it('record không throw khi DB lỗi', async () => {
    repository.save.mockRejectedValue(new Error('db down'));

    await expect(
      service.record({ context: 'Reputation', message: 'x' }),
    ).resolves.toBeUndefined();
  });

  it('getLogs trả log thật từ DB', async () => {
    const timestamp = new Date();
    repository.findAll.mockResolvedValue([
      Object.assign(new SystemLogEntity(), {
        id: 1,
        level: 'INFO',
        context: 'Reputation',
        message: 'SECURITY #5 ACCEPT',
        userId: 5,
        timestamp,
      }),
    ]);

    await expect(service.getLogs()).resolves.toEqual([
      {
        id: 1,
        time: timestamp,
        level: 'info',
        context: 'Reputation',
        message: 'SECURITY #5 ACCEPT',
        userId: 5,
      },
    ]);
  });
});
