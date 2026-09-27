import { SystemController } from './system.controller';
import { SystemService } from './system.service';

describe('SystemController', () => {
  it('trả nhật ký từ SystemService', async () => {
    const service = { getLogs: jest.fn().mockResolvedValue([]) };
    const controller = new SystemController(
      service as unknown as SystemService,
    );

    await expect(controller.getLogs()).resolves.toEqual([]);
    expect(service.getLogs).toHaveBeenCalled();
  });
});
