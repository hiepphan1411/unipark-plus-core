import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { ReputationService } from './reputation.service';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { REPUTATION_POLICY } from '../../reputation/util/reputation-parameters.policy';
import { parseRuntimePolicy } from '../../system/util/runtime-parameter.policy';
import { ReputationGateway } from './reputation.gateway';
import { ReputationEvent } from '../data-access/reputation-event.entity';
import { ReputationComplaint } from '../data-access/reputation-complaint.entity';
import {
  NewReputationEvent,
  ReputationEventRepository,
} from '../data-access/reputation-event.repository';
import {
  NewReputationComplaint,
  ReputationComplaintRepository,
} from '../data-access/reputation-complaint.repository';
import { ReputationLookupRepository } from '../data-access/reputation-lookup.repository';
import { User } from '../../auth/data-access/user.entity';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import {
  ComplaintSource,
  ComplaintStatus,
  ReputationEventType,
  ReputationStatusLabel,
} from '../util/reputation.constants';

const flush = () => new Promise((resolve) => setImmediate(resolve));

// DB giả trong bộ nhớ: lockUser mô phỏng SELECT ... FOR UPDATE bằng hàng đợi theo userId,
// khóa chỉ nhả khi transaction commit/rollback - đúng hành vi Postgres
class FakeDb {
  points = new Map<number, number>();
  events: ReputationEvent[] = [];
  private lockTails = new Map<number, Promise<void>>();
  private releases = new Map<EntityManager, (() => void)[]>();
  lockEnabled = true;

  async lockUser(manager: EntityManager, userId: number): Promise<User | null> {
    if (!this.points.has(userId)) {
      return null;
    }
    if (this.lockEnabled) {
      const previous = this.lockTails.get(userId) ?? Promise.resolve();
      let release!: () => void;
      const mine = new Promise<void>((resolve) => (release = resolve));
      this.lockTails.set(
        userId,
        previous.then(() => mine),
      );
      await previous;
      const list = this.releases.get(manager) ?? [];
      list.push(release);
      this.releases.set(manager, list);
    }
    const user = new User();
    user.id = userId;
    user.reputationPoint = this.points.get(userId)!;
    return user;
  }

  releaseLocks(manager: EntityManager): void {
    this.releases.get(manager)?.forEach((release) => release());
    this.releases.delete(manager);
  }
}

describe('ReputationService', () => {
  let db: FakeDb;
  let service: ReputationService;
  let eventRepository: jest.Mocked<
    Pick<ReputationEventRepository, 'create' | 'findPage' | 'countByTypeSince'>
  >;
  let complaintRepository: jest.Mocked<
    Pick<ReputationComplaintRepository, 'create'>
  >;
  let lookupRepository: jest.Mocked<
    Pick<
      ReputationLookupRepository,
      | 'lockUser'
      | 'setReputationPoint'
      | 'findUserById'
      | 'findVehicleOwnerId'
      | 'cameraExists'
    >
  >;
  let notificationService: jest.Mocked<Pick<NotificationService, 'send'>>;
  let gateway: jest.Mocked<Pick<ReputationGateway, 'emitViolation'>>;
  let commits: number;
  let rollbacks: number;
  let parameters: jest.Mocked<Pick<SystemParametersService, 'readPolicy'>>;

  beforeEach(() => {
    db = new FakeDb();
    db.points.set(1, 100);
    commits = 0;
    rollbacks = 0;

    eventRepository = {
      create: jest.fn(async (_manager, data: NewReputationEvent) => {
        await flush(); // tạo khe hở để 2 lệnh đồng thời có cơ hội chen nhau
        const event = Object.assign(new ReputationEvent(), data, {
          id: `event-${db.events.length + 1}`,
          occurredAt: new Date(),
        });
        db.events.push(event);
        return event;
      }),
      findPage: jest.fn(),
      countByTypeSince: jest.fn().mockResolvedValue({}),
    };
    complaintRepository = {
      create: jest.fn((data: NewReputationComplaint) =>
        Promise.resolve(
          Object.assign(new ReputationComplaint(), data, {
            id: 'complaint-1',
            status: ComplaintStatus.PENDING,
            submittedAt: new Date(),
            handledAt: null,
            handledBy: null,
            result: null,
          }),
        ),
      ),
    };
    lookupRepository = {
      lockUser: jest.fn((manager: EntityManager, userId: number) =>
        db.lockUser(manager, userId),
      ),
      setReputationPoint: jest.fn(
        async (_m, userId: number, points: number) => {
          await flush();
          db.points.set(userId, points);
        },
      ),
      findUserById: jest.fn(),
      findVehicleOwnerId: jest.fn(),
      cameraExists: jest.fn().mockResolvedValue(true),
    };
    notificationService = { send: jest.fn().mockResolvedValue(undefined) };
    gateway = { emitViolation: jest.fn() };

    parameters = {
      readPolicy: jest
        .fn()
        .mockResolvedValue(parseRuntimePolicy(REPUTATION_POLICY, new Map())),
    };
    const dataSource = {
      createQueryRunner: jest.fn(() => {
        const manager = {} as EntityManager;
        return {
          manager,
          connect: jest.fn().mockResolvedValue(undefined),
          startTransaction: jest.fn().mockResolvedValue(undefined),
          commitTransaction: jest.fn(() => {
            commits++;
            db.releaseLocks(manager);
            return Promise.resolve();
          }),
          rollbackTransaction: jest.fn(() => {
            rollbacks++;
            db.releaseLocks(manager);
            return Promise.resolve();
          }),
          release: jest.fn().mockResolvedValue(undefined),
        };
      }),
    } as unknown as DataSource;

    service = new ReputationService(
      dataSource,
      eventRepository as unknown as ReputationEventRepository,
      complaintRepository as unknown as ReputationComplaintRepository,
      lookupRepository as unknown as ReputationLookupRepository,
      notificationService as unknown as NotificationService,
      gateway as unknown as ReputationGateway,
      parameters as unknown as SystemParametersService,
    );
  });

  describe('ghiNhanSuKien', () => {
    it('VIOLATION_MODERATE: ghi dòng mới với điểm trước/sau đúng và trừ đúng 7 điểm', async () => {
      const event = await service.ghiNhanSuKien({
        userId: 1,
        loaiSuKien: ReputationEventType.VIOLATION_MODERATE,
      });

      expect(event).toMatchObject({
        impactPoints: -7,
        pointsBefore: 100,
        pointsAfter: 93,
      });
      expect(db.points.get(1)).toBe(93);
      expect(db.events).toHaveLength(1);
      expect(commits).toBe(1);
    });

    it('điểm không âm: 2 điểm bị VIOLATION_SEVERE (-15) thì dừng ở 0', async () => {
      db.points.set(1, 2);

      const event = await service.ghiNhanSuKien({
        userId: 1,
        loaiSuKien: ReputationEventType.VIOLATION_SEVERE,
      });

      expect(event.impactPoints).toBe(-15);
      expect(event.pointsBefore).toBe(2);
      expect(event.pointsAfter).toBe(0);
      expect(db.points.get(1)).toBe(0);
    });

    it('race condition: 2 lệnh đồng thời cho cùng user vẫn cộng dồn đúng nhờ khóa dòng', async () => {
      await Promise.all([
        service.ghiNhanSuKien({
          userId: 1,
          loaiSuKien: ReputationEventType.VIOLATION_MODERATE,
        }),
        service.ghiNhanSuKien({
          userId: 1,
          loaiSuKien: ReputationEventType.VIOLATION_SEVERE,
        }),
      ]);

      expect(db.points.get(1)).toBe(100 - 7 - 15);
      // Sự kiện sau phải đọc điểm sau của sự kiện trước - không có 2 dòng cùng diemTruocKhi
      expect(db.events[1].pointsBefore).toBe(db.events[0].pointsAfter);
      expect(lookupRepository.lockUser).toHaveBeenCalledTimes(2);
    });

    it('đối chứng: bỏ khóa dòng thì 2 lệnh đồng thời ghi đè lẫn nhau (lost update)', async () => {
      db.lockEnabled = false;

      await Promise.all([
        service.ghiNhanSuKien({
          userId: 1,
          loaiSuKien: ReputationEventType.VIOLATION_MODERATE,
        }),
        service.ghiNhanSuKien({
          userId: 1,
          loaiSuKien: ReputationEventType.VIOLATION_SEVERE,
        }),
      ]);

      expect(db.points.get(1)).not.toBe(100 - 7 - 15);
    });

    it('FRAUD_SUSPECTED thiếu ghiChu → 400, rollback, không ghi sự kiện', async () => {
      await expect(
        service.ghiNhanSuKien({
          userId: 1,
          loaiSuKien: ReputationEventType.FRAUD_SUSPECTED,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(eventRepository.create).not.toHaveBeenCalled();
      expect(rollbacks).toBe(1);
      expect(db.points.get(1)).toBe(100);
      expect(notificationService.send).not.toHaveBeenCalled();
    });

    it('COMPLAINT_ACCEPTED dùng điểm bù truyền vào thay vì map cố định', async () => {
      db.points.set(1, 85);

      const event = await service.ghiNhanSuKien({
        userId: 1,
        loaiSuKien: ReputationEventType.COMPLAINT_ACCEPTED,
        diemAnhHuong: 15,
        ghiChu: 'Camera nhận nhầm',
        khieuNaiId: 'complaint-9',
      });

      expect(event).toMatchObject({
        impactPoints: 15,
        pointsAfter: 100,
        complaintId: 'complaint-9',
      });
    });

    it('user không tồn tại → 404', async () => {
      await expect(
        service.ghiNhanSuKien({
          userId: 999,
          loaiSuKien: ReputationEventType.CHECKIN_CLEAN,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('gửi VIOLATION_DETECTED sau khi commit, không báo cho CHECKIN_CLEAN', async () => {
      await service.ghiNhanSuKien({
        userId: 1,
        loaiSuKien: ReputationEventType.VIOLATION_MINOR,
      });
      await service.ghiNhanSuKien({
        userId: 1,
        loaiSuKien: ReputationEventType.CHECKIN_CLEAN,
      });
      await flush();

      expect(notificationService.send).toHaveBeenCalledTimes(1);
      expect(notificationService.send).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 1,
          type: NotificationType.VIOLATION_DETECTED,
        }),
      );
    });
  });

  describe('handleViolationWebhook', () => {
    it('violationLevel=2 → VIOLATION_MODERATE, tạo phiếu PENDING và phát WebSocket', async () => {
      const result = await service.handleViolationWebhook({
        cameraId: 'cam-1',
        userId: 1,
        violationLevel: 2,
        imageUrl: 'https://cdn/violation.jpg',
      });

      expect(db.events[0]).toMatchObject({
        eventType: ReputationEventType.VIOLATION_MODERATE,
        cameraId: 'cam-1',
        evidenceUrl: 'https://cdn/violation.jpg',
        handledBy: null,
      });
      expect(complaintRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          originEventId: db.events[0].id,
          source: ComplaintSource.SYSTEM_REVIEW,
        }),
        expect.anything(),
      );
      const [payload] = gateway.emitViolation.mock.calls[0];
      expect(payload.event.anhMinhChung).toBe('https://cdn/violation.jpg');
      expect(payload.complaint.trangThai).toBe(ComplaintStatus.PENDING);
      expect(result).toEqual({
        eventId: db.events[0].id,
        complaintId: 'complaint-1',
      });
    });

    it('tra chủ xe khi chỉ có vehicleId', async () => {
      lookupRepository.findVehicleOwnerId.mockResolvedValue(1);

      await service.handleViolationWebhook({
        cameraId: 'cam-1',
        vehicleId: 5,
        violationLevel: 1,
        imageUrl: 'x.jpg',
      });

      expect(db.events[0].userId).toBe(1);
      expect(db.events[0].eventType).toBe(ReputationEventType.VIOLATION_MINOR);
    });

    it('camera không tồn tại → 404, không ghi gì', async () => {
      lookupRepository.cameraExists.mockResolvedValue(false);

      await expect(
        service.handleViolationWebhook({
          cameraId: 'cam-x',
          userId: 1,
          violationLevel: 3,
          imageUrl: 'x.jpg',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(db.events).toHaveLength(0);
      expect(gateway.emitViolation).not.toHaveBeenCalled();
    });
  });

  describe('getMySummary / getMyHistory', () => {
    it.each([
      [95, ReputationStatusLabel.XUAT_SAC],
      [90, ReputationStatusLabel.XUAT_SAC],
      [70, ReputationStatusLabel.TOT],
      [50, ReputationStatusLabel.CAN_CAI_THIEN],
      [49, ReputationStatusLabel.CANH_BAO],
      [0, ReputationStatusLabel.HAN_CHE],
    ])('điểm %i → nhãn %s', async (points, label) => {
      lookupRepository.findUserById.mockResolvedValue(
        Object.assign(new User(), { id: 1, reputationPoint: points }),
      );
      eventRepository.countByTypeSince.mockResolvedValue({
        [ReputationEventType.VIOLATION_MINOR]: 2,
      });

      const summary = await service.getMySummary(1);

      expect(summary.diemUyTin).toBe(points);
      expect(summary.nhanTinhTrang).toBe(label);
      expect(summary.viPham).toEqual({
        mucNhe: 2,
        mucTrungBinh: 0,
        mucNghiemTrong: 0,
      });
    });

    it.each([
      {
        counts: { [ReputationEventType.OVERNIGHT_STAY]: 1 },
        expectedModerate: 1,
      },
      {
        counts: {
          [ReputationEventType.VIOLATION_MODERATE]: 1,
          [ReputationEventType.OVERNIGHT_STAY]: 1,
        },
        expectedModerate: 2,
      },
    ])(
      'tính gửi xe qua đêm vào mức trung bình trên mobile và quản trị ($expectedModerate)',
      async ({ counts, expectedModerate }) => {
        lookupRepository.findUserById.mockResolvedValue(
          Object.assign(new User(), { id: 1, reputationPoint: 97 }),
        );
        eventRepository.countByTypeSince.mockResolvedValue(counts);
        eventRepository.findPage.mockResolvedValue([[], 0]);

        const mobileSummary = await service.getMySummary(1);
        const adminSummary = await service.getUserScore(1, {
          page: 1,
          limit: 20,
        });

        const expected = {
          diemUyTin: 97,
          viPham: {
            mucNhe: 0,
            mucTrungBinh: expectedModerate,
            mucNghiemTrong: 0,
          },
        };
        expect(mobileSummary).toMatchObject(expected);
        expect(adminSummary).toMatchObject(expected);
        expect(eventRepository.countByTypeSince).toHaveBeenCalledWith(
          1,
          expect.any(Date),
          expect.arrayContaining([ReputationEventType.OVERNIGHT_STAY]),
        );
      },
    );

    it('lịch sử không lộ cameraId/nguoiXuLy', async () => {
      const event = Object.assign(new ReputationEvent(), {
        id: 'e1',
        userId: 1,
        eventType: ReputationEventType.VIOLATION_MINOR,
        impactPoints: -3,
        pointsBefore: 100,
        pointsAfter: 97,
        cameraId: 'cam-secret',
        handledBy: 42,
        evidenceUrl: null,
        note: null,
        complaintId: null,
        occurredAt: new Date(),
      });
      eventRepository.findPage.mockResolvedValue([[event], 1]);

      const history = await service.getMyHistory(1, { page: 1, limit: 20 });

      expect(history.items[0]).not.toHaveProperty('cameraId');
      expect(history.items[0]).not.toHaveProperty('nguoiXuLy');
      expect(history.items[0].nhanSuKien).toBe('Vi phạm mức 1 (nhẹ)');
    });
  });

  describe('configured reputation policy', () => {
    const defaults = () => parseRuntimePolicy(REPUTATION_POLICY, new Map());
    it('applies changed penalties only to new events without rewriting prior events', async () => {
      await service.ghiNhanSuKien({
        userId: 1,
        loaiSuKien: ReputationEventType.VIOLATION_MINOR,
      });
      parameters.readPolicy.mockResolvedValue({
        ...defaults(),
        minorPenalty: -9,
      });
      await service.ghiNhanSuKien({
        userId: 1,
        loaiSuKien: ReputationEventType.VIOLATION_MINOR,
      });
      expect(db.points.get(1)).toBe(88);
      expect(db.events[0].impactPoints).toBe(-3);
      expect(db.events[1].impactPoints).toBe(-9);
    });
    it('keeps complaint compensation from the original event after penalty policy changes', async () => {
      await service.ghiNhanSuKien({
        userId: 1,
        loaiSuKien: ReputationEventType.VIOLATION_MINOR,
      });
      parameters.readPolicy.mockResolvedValue({
        ...defaults(),
        minorPenalty: -50,
        moderatePenalty: -50,
        severePenalty: -50,
        fraudPenalty: -50,
      });
      await service.ghiNhanSuKien({
        userId: 1,
        loaiSuKien: ReputationEventType.COMPLAINT_ACCEPTED,
        diemAnhHuong: 3,
        ghiChu: 'Hoàn điểm sự kiện gốc',
      });
      expect(db.points.get(1)).toBe(100);
      expect(db.events[1].impactPoints).toBe(3);
    });
    it('uses the configured clean-checkin reward', async () => {
      parameters.readPolicy.mockResolvedValue({
        ...defaults(),
        cleanCheckinPoints: 2,
        maxPoints: 200,
      });
      await service.ghiNhanSuKien({
        userId: 1,
        loaiSuKien: ReputationEventType.CHECKIN_CLEAN,
      });
      expect(db.points.get(1)).toBe(102);
    });
    it('uses configured labels and statistics days in the real summary response', async () => {
      parameters.readPolicy.mockResolvedValue({
        ...defaults(),
        summaryWindowDays: 7,
        excellentThreshold: 95,
        goodThreshold: 80,
        improvementThreshold: 60,
      });
      lookupRepository.findUserById.mockResolvedValue(
        Object.assign(new User(), { id: 1, reputationPoint: 90 }),
      );
      const before = Date.now();
      const summary = await service.getMySummary(1);
      expect(summary).toMatchObject({
        soNgayThongKe: 7,
        nhanTinhTrang: ReputationStatusLabel.TOT,
      });
      const since = eventRepository.countByTypeSince.mock.calls[0][1].getTime();
      expect(Math.abs(since - (before - 7 * 86400000))).toBeLessThan(1000);
    });
  });
});
