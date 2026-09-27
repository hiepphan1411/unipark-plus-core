import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { IncidentService } from './incident.service';
import { IncidentEntity } from '../../data-access/incident.entity';

function buildIncident(
  overrides: Partial<IncidentEntity> = {},
): IncidentEntity {
  return Object.assign(new IncidentEntity(), {
    id: 10,
    level: 'severe',
    type: 'wrong_plate',
    description: 'Sai biển số so với thẻ',
    plate: '59F1-99999',
    slot: 'A-12',
    status: 'pending',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
}

describe('IncidentService', () => {
  let service: IncidentService;
  // save/create của Repository có nhiều overload - khai mock thẳng bằng jest.Mock cho gọn
  let incidentRepo: Record<
    'count' | 'find' | 'findOne' | 'create' | 'save',
    jest.Mock
  >;

  beforeEach(() => {
    incidentRepo = {
      count: jest.fn(),
      find: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn((data: Partial<IncidentEntity>) =>
        Object.assign(new IncidentEntity(), data),
      ),
      save: jest.fn((entity: IncidentEntity) => Promise.resolve(entity)),
    };

    service = new IncidentService(
      incidentRepo as unknown as Repository<IncidentEntity>,
    );
  });

  describe('getIncidents', () => {
    it('bảng rỗng: trả dữ liệu mẫu, không truy vấn find', async () => {
      incidentRepo.count.mockResolvedValue(0);

      const result = await service.getIncidents();

      expect(result.length).toBeGreaterThan(0);
      expect(result.every((i: IncidentEntity) => i.status === 'pending')).toBe(
        true,
      );
      expect(incidentRepo.find).not.toHaveBeenCalled();
    });

    it('có dữ liệu: đọc từ DB, mới nhất lên đầu', async () => {
      const incidents = [buildIncident()];
      incidentRepo.count.mockResolvedValue(1);
      incidentRepo.find.mockResolvedValue(incidents);

      await expect(service.getIncidents()).resolves.toBe(incidents);
      expect(incidentRepo.find).toHaveBeenCalledWith({
        order: { createdAt: 'DESC' },
      });
    });
  });

  describe('resolveIncident', () => {
    it('chuyển trạng thái sang resolved rồi lưu', async () => {
      const incident = buildIncident();
      incidentRepo.findOne.mockResolvedValue(incident);

      const result = await service.resolveIncident(10);

      expect(incidentRepo.findOne).toHaveBeenCalledWith({ where: { id: 10 } });
      expect(result.status).toBe('resolved');
      expect(incidentRepo.save).toHaveBeenCalledWith(incident);
    });

    it('ném NotFoundException khi không có sự cố', async () => {
      incidentRepo.findOne.mockResolvedValue(null);

      await expect(service.resolveIncident(999)).rejects.toThrow(
        NotFoundException,
      );
      expect(incidentRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('manualOverride', () => {
    it('ghi nhận lượt mở cổng thủ công như 1 sự cố đã xử lý', async () => {
      const result = await service.manualOverride({
        plate: '51H-123.45',
        gate: 'EXIT-1',
        reason: 'Barrier kẹt',
      });

      expect(result).toMatchObject({
        type: 'manual_override',
        level: 'medium',
        plate: '51H-123.45',
        slot: 'EXIT-1',
        description: 'Barrier kẹt',
        status: 'resolved',
      });
      expect(incidentRepo.save).toHaveBeenCalled();
    });

    it('không có lý do: dùng mô tả mặc định', async () => {
      const result = await service.manualOverride({ plate: '51H-123.45' });

      expect(result.description).toBe('Bảo vệ can thiệp mở cổng');
    });
  });
});
