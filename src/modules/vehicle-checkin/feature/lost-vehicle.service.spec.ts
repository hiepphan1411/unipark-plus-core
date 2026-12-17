import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { LostVehicleService } from './lost-vehicle.service';
import { GateAuditService } from './gate-audit.service';
import { LostVehicleReportRepository } from '../data-access/lost-vehicle-report.repository';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { UserRepository } from '../../auth/data-access/user.repository';
import { NotificationService } from '../../notification/feature/notification.service';
import { LostVehicleReport } from '../data-access/lost-vehicle-report.entity';
import { ParkingSession } from '../data-access/parking-session.entity';
import { Vehicle } from '../data-access/vehicle.entity';
import {
  LostReportSessionState,
  LostVehicleEventAction,
  LostVehicleReportStatus,
} from '../util/lost-vehicle.constants';
import { LostVehicleResolveOutcome } from '../dto/lost-vehicle.dto';
import { CheckinStatus } from '../util/vehicle-checkin.constants';

const GUARD = { userId: 7, role: 'security', ipAddress: null };
const ADMIN = { userId: 1, role: 'admin', ipAddress: null };

function buildReport(overrides: Partial<LostVehicleReport> = {}) {
  return Object.assign(new LostVehicleReport(), {
    id: '0b6f1d0e-0000-4000-8000-000000000001',
    code: 'BM-0001',
    vehicleId: 3,
    plate: '59X1-123.45',
    ownerUserId: 42,
    reporterUserId: 42,
    reporterName: 'Chủ xe',
    reporterPhone: '0901234567',
    description: 'Gửi lúc 7h, 11h ra không thấy xe',
    sessionId: 'sess-1',
    sessionState: LostReportSessionState.IN_LOT,
    holdActive: true,
    status: LostVehicleReportStatus.OPEN,
    assignedTo: null,
    assignedName: null,
    resolution: null,
    resolvedBy: null,
    resolvedAt: null,
    createdAt: new Date('2026-12-17T04:00:00Z'),
    updatedAt: new Date('2026-12-17T04:00:00Z'),
    ...overrides,
  });
}

describe('LostVehicleService', () => {
  let service: LostVehicleService;
  let reports: jest.Mocked<
    Pick<
      LostVehicleReportRepository,
      | 'create'
      | 'update'
      | 'addEvent'
      | 'findById'
      | 'findOpenByVehicle'
      | 'findActiveHold'
      | 'findEvents'
      | 'listByReporterOrOwner'
    >
  >;
  let vehicles: jest.Mocked<
    Pick<
      VehicleCheckinRepository,
      | 'findVehicleByIdForUser'
      | 'findActiveSessionByVehicleId'
      | 'findRecentSessionsByVehicleId'
      | 'findSessionById'
      | 'findVehicleByNormalizedPlateWithOwner'
    >
  >;
  let notifications: jest.Mocked<
    Pick<NotificationService, 'send' | 'sendToRole'>
  >;

  beforeEach(() => {
    reports = {
      create: jest.fn((data, _events) =>
        Promise.resolve(buildReport({ ...data, code: 'BM-0001' })),
      ),
      update: jest.fn((report, changes, _events) =>
        Promise.resolve(Object.assign(report, changes)),
      ),
      addEvent: jest.fn().mockResolvedValue(undefined),
      findById: jest.fn(),
      findOpenByVehicle: jest.fn().mockResolvedValue(null),
      findActiveHold: jest.fn(),
      findEvents: jest.fn().mockResolvedValue([]),
      listByReporterOrOwner: jest.fn().mockResolvedValue([]),
    };
    vehicles = {
      findVehicleByIdForUser: jest.fn().mockResolvedValue(
        Object.assign(new Vehicle(), {
          id: 3,
          plate: '59X1-123.45',
          userId: 42,
        }),
      ),
      findActiveSessionByVehicleId: jest.fn().mockResolvedValue(null),
      findRecentSessionsByVehicleId: jest.fn().mockResolvedValue([]),
      findSessionById: jest.fn().mockResolvedValue(null),
      findVehicleByNormalizedPlateWithOwner: jest.fn(),
    };
    notifications = {
      send: jest.fn().mockResolvedValue(undefined),
      sendToRole: jest.fn().mockResolvedValue(1),
    };
    service = new LostVehicleService(
      reports as unknown as LostVehicleReportRepository,
      vehicles as unknown as VehicleCheckinRepository,
      {
        findById: jest.fn().mockResolvedValue({ fullName: 'Nguyễn Văn Bảo' }),
      } as unknown as UserRepository,
      notifications as unknown as NotificationService,
      {
        findForSessions: jest.fn().mockResolvedValue(new Map()),
      } as unknown as GateAuditService,
    );
  });

  describe('chủ xe báo mất', () => {
    it('xe còn trong bãi: giữ xe ngay và báo mọi bảo vệ, admin', async () => {
      vehicles.findActiveSessionByVehicleId.mockResolvedValue(
        Object.assign(new ParkingSession(), {
          id: 'sess-1',
          status: CheckinStatus.CHECKED_IN,
        }),
      );

      await service.createForOwner(42, {
        vehicleId: 3,
        description: 'Gửi lúc 7h, 11h ra không thấy xe',
      });

      const [data, events] = reports.create.mock.calls[0];
      expect(data).toMatchObject({
        sessionId: 'sess-1',
        sessionState: LostReportSessionState.IN_LOT,
        holdActive: true,
        status: LostVehicleReportStatus.OPEN,
      });
      expect(events.map((e) => e.action)).toEqual([
        LostVehicleEventAction.CREATED,
        LostVehicleEventAction.HOLD_PLACED,
      ]);
      expect(notifications.sendToRole).toHaveBeenCalledWith(
        expect.objectContaining({ role: 'security' }),
      );
      expect(notifications.sendToRole).toHaveBeenCalledWith(
        expect.objectContaining({ role: 'admin' }),
      );
    });

    it('xe đã ra trước khi báo: không giữ, gắn lượt gần nhất làm bằng chứng', async () => {
      vehicles.findRecentSessionsByVehicleId.mockResolvedValue([
        Object.assign(new ParkingSession(), {
          id: 'sess-old',
          status: CheckinStatus.CHECKED_OUT,
          exitTime: new Date('2026-12-17T03:15:00Z'),
        }),
      ]);

      await service.createForOwner(42, {
        vehicleId: 3,
        description: 'Gửi lúc 7h, 11h ra không thấy xe',
      });

      expect(reports.create.mock.calls[0][0]).toMatchObject({
        sessionId: 'sess-old',
        sessionState: LostReportSessionState.LEFT,
        holdActive: false,
      });
    });

    it('xe không phải của mình: 404', async () => {
      vehicles.findVehicleByIdForUser.mockResolvedValue(null);
      await expect(
        service.createForOwner(42, {
          vehicleId: 99,
          description: 'Không thấy xe đâu cả',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('xe đã có vụ đang mở: 409', async () => {
      reports.findOpenByVehicle.mockResolvedValue(buildReport());
      await expect(
        service.createForOwner(42, {
          vehicleId: 3,
          description: 'Không thấy xe đâu cả',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('kết luận', () => {
    it('bảo vệ không được tự kết luận xác nhận mất xe', async () => {
      reports.findById.mockResolvedValue(buildReport());
      await expect(
        service.resolve(buildReport().id, GUARD, {
          outcome: LostVehicleResolveOutcome.CONFIRMED_LOST,
          resolution: 'Đã xem camera, xe bị dắt ra lúc 9h',
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(reports.update).not.toHaveBeenCalled();
    });

    it('tìm thấy xe: thôi giữ xe, ghi kết luận và báo chủ xe', async () => {
      const report = buildReport();
      reports.findById.mockResolvedValue(report);

      await service.resolve(report.id, GUARD, {
        outcome: LostVehicleResolveOutcome.FOUND,
        resolution: 'Xe ở dãy C do người nhà dời chỗ',
      });

      const [, changes, events] = reports.update.mock.calls[0];
      expect(changes).toMatchObject({
        status: LostVehicleReportStatus.FOUND,
        holdActive: false,
        resolvedBy: 7,
      });
      expect(events.map((e) => e.action)).toEqual([
        LostVehicleEventAction.FOUND,
        LostVehicleEventAction.HOLD_RELEASED,
      ]);
      expect(notifications.send).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 42 }),
      );
    });

    it('admin xác nhận mất xe được', async () => {
      reports.findById.mockResolvedValue(buildReport({ holdActive: false }));
      await service.resolve(buildReport().id, ADMIN, {
        outcome: LostVehicleResolveOutcome.CONFIRMED_LOST,
        resolution: 'Đã xem camera, xe bị dắt ra lúc 9h',
      });
      expect(reports.update.mock.calls[0][1]).toMatchObject({
        status: LostVehicleReportStatus.CONFIRMED_LOST,
      });
    });

    it('vụ đã đóng thì không đổi được nữa', async () => {
      reports.findById.mockResolvedValue(
        buildReport({ status: LostVehicleReportStatus.FOUND }),
      );
      await expect(
        service.addNote(buildReport().id, GUARD, 'ghi thêm'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  it('có người lấy xe đang bị giữ: ghi vào dòng thời gian và báo bảo vệ', async () => {
    await service.recordBlockedExit(buildReport(), 'card', {
      plate: '59X1-123.45',
    });

    expect(reports.addEvent).toHaveBeenCalledWith(
      buildReport().id,
      expect.objectContaining({ action: LostVehicleEventAction.EXIT_BLOCKED }),
    );
    expect(notifications.sendToRole).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Có người đang lấy xe báo mất 59X1-123.45',
      }),
    );
  });

  it('chủ xe chỉ huỷ được vụ của mình', async () => {
    reports.findById.mockResolvedValue(buildReport());
    await expect(service.cancelMine(99, buildReport().id)).rejects.toThrow(
      NotFoundException,
    );
  });
});
