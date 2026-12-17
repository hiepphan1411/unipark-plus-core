import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { ComplaintService } from './complaint.service';
import { ReputationService } from './reputation.service';
import { ReputationGateway } from './reputation.gateway';
import { ReputationEvent } from '../data-access/reputation-event.entity';
import { ReputationComplaint } from '../data-access/reputation-complaint.entity';
import { ReputationEventRepository } from '../data-access/reputation-event.repository';
import {
  NewReputationComplaint,
  ReputationComplaintRepository,
} from '../data-access/reputation-complaint.repository';
import { ReputationLookupRepository } from '../data-access/reputation-lookup.repository';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import { SystemService } from '../../system/feature/system/system.service';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { UserRole } from '../../auth/util/auth.constants';
import {
  ComplaintAction,
  ComplaintSource,
  ComplaintStatus,
  ReputationEventType,
} from '../util/reputation.constants';

function buildEvent(overrides: Partial<ReputationEvent> = {}): ReputationEvent {
  return Object.assign(new ReputationEvent(), {
    id: 'event-1',
    userId: 7,
    eventType: ReputationEventType.VIOLATION_SEVERE,
    impactPoints: -15,
    pointsBefore: 100,
    pointsAfter: 85,
    cameraId: 'cam-1',
    evidenceUrl: 'https://cdn/evidence.jpg',
    handledBy: null,
    note: null,
    complaintId: null,
    occurredAt: new Date(),
    ...overrides,
  });
}

function buildComplaint(
  overrides: Partial<ReputationComplaint> = {},
): ReputationComplaint {
  return Object.assign(new ReputationComplaint(), {
    id: 'complaint-1',
    userId: 7,
    originEventId: 'event-1',
    source: ComplaintSource.USER,
    reason: 'Camera nhận nhầm',
    attachmentUrl: null,
    status: ComplaintStatus.PENDING,
    handledBy: null,
    result: null,
    submittedAt: new Date(),
    handledAt: null,
    ...overrides,
  });
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

const guard: RequestUser = {
  userId: 50,
  role: UserRole.SECURITY,
  tokenVersion: 0,
};
const admin: RequestUser = {
  userId: 60,
  role: UserRole.ADMIN,
  tokenVersion: 0,
};

describe('ComplaintService', () => {
  let service: ComplaintService;
  let complaintRepository: jest.Mocked<
    Pick<
      ReputationComplaintRepository,
      | 'create'
      | 'existsUserComplaintForEvent'
      | 'existsAcceptedForEvent'
      | 'lockById'
      | 'saveResolution'
      | 'findByIdWithEvent'
      | 'findPage'
      | 'findPageByUser'
    >
  >;
  let eventRepository: jest.Mocked<Pick<ReputationEventRepository, 'findById'>>;
  let lookupRepository: jest.Mocked<
    Pick<ReputationLookupRepository, 'lockUser'>
  >;
  let reputationService: jest.Mocked<
    Pick<ReputationService, 'applyEvent' | 'runInTransaction'>
  >;
  let notificationService: jest.Mocked<Pick<NotificationService, 'send'>>;
  let systemService: jest.Mocked<Pick<SystemService, 'record'>>;
  let gateway: jest.Mocked<
    Pick<ReputationGateway, 'emitComplaintCreated' | 'emitComplaintUpdated'>
  >;
  let stored: ReputationComplaint;

  beforeEach(() => {
    stored = buildComplaint();
    complaintRepository = {
      create: jest.fn((data: NewReputationComplaint) =>
        Promise.resolve(buildComplaint({ ...data, id: 'complaint-new' })),
      ),
      existsUserComplaintForEvent: jest.fn().mockResolvedValue(false),
      existsAcceptedForEvent: jest.fn().mockResolvedValue(false),
      lockById: jest.fn().mockImplementation(() => Promise.resolve(stored)),
      saveResolution: jest.fn((_m, c: ReputationComplaint) =>
        Promise.resolve(c),
      ),
      findByIdWithEvent: jest
        .fn()
        .mockImplementation(() => Promise.resolve(stored)),
      findPage: jest.fn(),
      findPageByUser: jest.fn(),
    };
    eventRepository = { findById: jest.fn().mockResolvedValue(buildEvent()) };
    lookupRepository = { lockUser: jest.fn().mockResolvedValue(null) };
    reputationService = {
      applyEvent: jest.fn((_m, params) =>
        Promise.resolve(buildEvent({ id: 'refund-event', ...params })),
      ),
      runInTransaction: jest.fn(
        (work: (manager: EntityManager) => Promise<unknown>) =>
          work({} as EntityManager),
      ) as never,
    };
    notificationService = { send: jest.fn().mockResolvedValue(undefined) };
    systemService = { record: jest.fn().mockResolvedValue(undefined) };
    gateway = {
      emitComplaintCreated: jest.fn(),
      emitComplaintUpdated: jest.fn(),
    };

    service = new ComplaintService(
      complaintRepository as unknown as ReputationComplaintRepository,
      eventRepository as unknown as ReputationEventRepository,
      lookupRepository as unknown as ReputationLookupRepository,
      reputationService as unknown as ReputationService,
      notificationService as unknown as NotificationService,
      systemService as unknown as SystemService,
      gateway as unknown as ReputationGateway,
    );
  });

  describe('createComplaint', () => {
    const dto = { suKienGocId: 'event-1', lyDoKhieuNai: 'Tôi đậu đúng ô' };

    it('tạo khiếu nại PENDING và báo cho màn hình bảo vệ', async () => {
      const result = await service.createComplaint(7, dto);

      expect(result.trangThai).toBe(ComplaintStatus.PENDING);
      expect(complaintRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ source: ComplaintSource.USER, userId: 7 }),
      );
      expect(gateway.emitComplaintCreated).toHaveBeenCalled();
    });

    it('sự kiện của người khác → 403', async () => {
      await expect(service.createComplaint(8, dto)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(complaintRepository.create).not.toHaveBeenCalled();
    });

    it.each([
      ReputationEventType.CHECKIN_CLEAN,
      ReputationEventType.FRAUD_SUSPECTED,
      ReputationEventType.COMPLAINT_ACCEPTED,
    ])('không khiếu nại được %s → 400', async (eventType) => {
      eventRepository.findById.mockResolvedValue(buildEvent({ eventType }));

      await expect(service.createComplaint(7, dto)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('quá 7 ngày kể từ lúc bị trừ điểm → 400, không tạo khiếu nại', async () => {
      eventRepository.findById.mockResolvedValue(
        buildEvent({
          occurredAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
        }),
      );

      await expect(service.createComplaint(7, dto)).rejects.toThrow(
        'Đã quá 7 ngày',
      );
      expect(complaintRepository.create).not.toHaveBeenCalled();
    });

    it('khiếu nại lần 2 cùng sự kiện → 400', async () => {
      complaintRepository.existsUserComplaintForEvent.mockResolvedValue(true);

      await expect(service.createComplaint(7, dto)).rejects.toThrow(
        'Sự kiện này đã được khiếu nại',
      );
      expect(complaintRepository.create).not.toHaveBeenCalled();
    });

    it('sự kiện không tồn tại → 404', async () => {
      eventRepository.findById.mockResolvedValue(null);

      await expect(service.createComplaint(7, dto)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('Bảo vệ xử lý', () => {
    it('accept: ghi sự kiện COMPLAINT_ACCEPTED mới hoàn đúng số điểm, không đụng sự kiện gốc', async () => {
      const result = await service.process(
        'complaint-1',
        guard,
        ComplaintAction.ACCEPT,
        { ketQua: 'Ảnh cho thấy xe đậu đúng ô' },
        ComplaintStatus.PENDING,
      );
      await flush();

      expect(reputationService.applyEvent).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          userId: 7,
          loaiSuKien: ReputationEventType.COMPLAINT_ACCEPTED,
          diemAnhHuong: 15,
          khieuNaiId: 'complaint-1',
          nguoiXuLy: guard.userId,
          ghiChu: 'Ảnh cho thấy xe đậu đúng ô',
        }),
      );
      expect(result.trangThai).toBe(ComplaintStatus.ACCEPTED);
      expect(stored.handledBy).toBe(guard.userId);
      expect(stored.handledAt).toBeInstanceOf(Date);
      expect(lookupRepository.lockUser).toHaveBeenCalledWith(
        expect.anything(),
        7,
      );
      expect(notificationService.send).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 7,
          type: NotificationType.VIOLATION_COMPLAINT_RESOLVED,
        }),
      );
      expect(systemService.record).toHaveBeenCalledWith(
        expect.objectContaining({ userId: guard.userId }),
      );
      // Bảo vệ khác đang mở màn thấy khiếu nại đã được xử lý
      expect(gateway.emitComplaintUpdated).toHaveBeenCalledWith(
        expect.objectContaining({ status: ComplaintStatus.ACCEPTED }),
      );
    });

    it('accept hoàn đúng số điểm thực trừ khi sự kiện gốc bị chặn ở 0', async () => {
      eventRepository.findById.mockResolvedValue(
        buildEvent({ pointsBefore: 2, pointsAfter: 0 }),
      );

      await service.process(
        'complaint-1',
        guard,
        ComplaintAction.ACCEPT,
        { ketQua: 'OK' },
        ComplaintStatus.PENDING,
      );

      expect(reputationService.applyEvent).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ diemAnhHuong: 2 }),
      );
    });

    it('sự kiện gốc đã được hoàn điểm qua khiếu nại khác → 400', async () => {
      complaintRepository.existsAcceptedForEvent.mockResolvedValue(true);

      await expect(
        service.process(
          'complaint-1',
          guard,
          ComplaintAction.ACCEPT,
          { ketQua: 'OK' },
          ComplaintStatus.PENDING,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(reputationService.applyEvent).not.toHaveBeenCalled();
    });

    it('reject không có ketQua → 400', async () => {
      await expect(
        service.process(
          'complaint-1',
          guard,
          ComplaintAction.REJECT,
          {},
          ComplaintStatus.PENDING,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(complaintRepository.saveResolution).not.toHaveBeenCalled();
    });

    it('reject: REJECTED + thông báo, không hoàn điểm', async () => {
      await service.process(
        'complaint-1',
        guard,
        ComplaintAction.REJECT,
        { ketQua: 'Camera ghi rõ xe chặn lối đi' },
        ComplaintStatus.PENDING,
      );
      await flush();

      expect(stored.status).toBe(ComplaintStatus.REJECTED);
      expect(reputationService.applyEvent).not.toHaveBeenCalled();
      expect(notificationService.send).toHaveBeenCalledWith(
        expect.objectContaining({
          type: NotificationType.VIOLATION_COMPLAINT_RESOLVED,
        }),
      );
    });

    it('escalate → ESCALATED, sau đó bảo vệ không accept/reject được nữa', async () => {
      await service.process(
        'complaint-1',
        guard,
        ComplaintAction.ESCALATE,
        {},
        ComplaintStatus.PENDING,
      );
      await flush();

      expect(stored.status).toBe(ComplaintStatus.ESCALATED);
      expect(notificationService.send).not.toHaveBeenCalled();
      expect(gateway.emitComplaintUpdated).toHaveBeenCalledTimes(1);
      expect(systemService.record).toHaveBeenCalled();

      for (const action of [ComplaintAction.ACCEPT, ComplaintAction.REJECT]) {
        await expect(
          service.process(
            'complaint-1',
            guard,
            action,
            { ketQua: 'x' },
            ComplaintStatus.PENDING,
          ),
        ).rejects.toThrow('Khiếu nại không ở trạng thái chờ xử lý');
      }
    });

    it('khiếu nại không tồn tại → 404', async () => {
      complaintRepository.lockById.mockResolvedValue(null);

      await expect(
        service.process(
          'missing',
          guard,
          ComplaintAction.ESCALATE,
          {},
          ComplaintStatus.PENDING,
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('Admin xử lý khiếu nại leo thang', () => {
    it('admin-accept complaint ESCALATED → COMPLAINT_ACCEPTED, hoàn đúng điểm', async () => {
      stored = buildComplaint({ status: ComplaintStatus.ESCALATED });

      await service.process(
        'complaint-1',
        admin,
        ComplaintAction.ACCEPT,
        { ketQua: 'Admin xác nhận nhận diện sai' },
        ComplaintStatus.ESCALATED,
      );

      expect(stored.status).toBe(ComplaintStatus.ACCEPTED);
      expect(stored.handledBy).toBe(admin.userId);
      expect(reputationService.applyEvent).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          loaiSuKien: ReputationEventType.COMPLAINT_ACCEPTED,
          diemAnhHuong: 15,
        }),
      );
    });

    it('admin-accept complaint chưa leo thang → 400', async () => {
      await expect(
        service.process(
          'complaint-1',
          admin,
          ComplaintAction.ACCEPT,
          { ketQua: 'x' },
          ComplaintStatus.ESCALATED,
        ),
      ).rejects.toThrow('Khiếu nại chưa được leo thang lên Admin');
    });
  });
});
