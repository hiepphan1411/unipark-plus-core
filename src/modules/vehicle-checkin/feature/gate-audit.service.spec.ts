import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { GateAuditService } from './gate-audit.service';
import { GateAuditLogRepository } from '../data-access/gate-audit-log.repository';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { UserRepository } from '../../auth/data-access/user.repository';
import { NotificationService } from '../../notification/feature/notification.service';
import { GateAuditLog } from '../data-access/gate-audit-log.entity';
import {
  GateAuditAction,
  GateAuditErrorMessage,
  GateOverrideReason,
  OverrideIdentityProof,
} from '../util/gate-audit.constants';
import {
  GATE_AUDIT_GENESIS_HASH,
  computeGateAuditHash,
  verifyGateAuditChain,
  type ChainedGateAudit,
} from '../util/gate-audit-chain.util';

const GUARD = { userId: 7, role: 'security', ipAddress: '10.0.0.5' };
const ADMIN = { userId: 1, role: 'admin', ipAddress: '10.0.0.9' };

function buildLog(overrides: Partial<GateAuditLog> = {}): GateAuditLog {
  return Object.assign(new GateAuditLog(), {
    id: '5',
    chainSeq: '5',
    action: GateAuditAction.MANUAL_CHECKOUT,
    direction: 'exit',
    sessionId: 'session-1',
    plate: '59X1-123.45',
    ownerUserId: 42,
    operatorName: 'Nguyễn Văn Bảo',
    reason: GateOverrideReason.LOST_CARD,
    occurredAt: new Date('2026-12-17T03:15:00.000Z'),
    ...overrides,
  });
}

describe('GateAuditService', () => {
  let service: GateAuditService;
  let auditRepository: jest.Mocked<
    Pick<GateAuditLogRepository, 'append' | 'list' | 'verifyChain'>
  >;
  let vehicleRepository: jest.Mocked<
    Pick<VehicleCheckinRepository, 'hasLockedCard'>
  >;
  let userRepository: jest.Mocked<Pick<UserRepository, 'findById'>>;
  let notificationService: jest.Mocked<
    Pick<NotificationService, 'send' | 'sendToRole'>
  >;

  beforeEach(() => {
    auditRepository = {
      append: jest.fn((data) =>
        Promise.resolve(buildLog({ ...data, chainSeq: '9' })),
      ),
      list: jest.fn().mockResolvedValue([]),
      verifyChain: jest.fn(),
    };
    vehicleRepository = { hasLockedCard: jest.fn().mockResolvedValue(false) };
    userRepository = {
      findById: jest
        .fn()
        .mockResolvedValue({ fullName: 'Nguyễn Văn Bảo', email: 'b@x.vn' }),
    };
    notificationService = {
      send: jest.fn().mockResolvedValue(undefined),
      sendToRole: jest.fn().mockResolvedValue(1),
    };
    service = new GateAuditService(
      auditRepository as unknown as GateAuditLogRepository,
      vehicleRepository as unknown as VehicleCheckinRepository,
      userRepository as unknown as UserRepository,
      notificationService as unknown as NotificationService,
    );
  });

  describe('assertOverrideAllowed', () => {
    it('lý do "Khác" mà không ghi nội dung: từ chối', async () => {
      await expect(
        service.assertOverrideAllowed({
          direction: 'entry',
          context: { reason: GateOverrideReason.OTHER, note: ' ok ' },
          hasCredential: false,
          ownerUserId: null,
          operator: GUARD,
        }),
      ).rejects.toThrow(GateAuditErrorMessage.NOTE_REQUIRED);
    });

    it('xe đã đăng ký ra không có thẻ/điện thoại: bắt chọn giấy tờ đã đối chiếu', async () => {
      await expect(
        service.assertOverrideAllowed({
          direction: 'exit',
          context: { reason: GateOverrideReason.LOST_CARD },
          hasCredential: false,
          ownerUserId: 42,
          operator: GUARD,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('có thẻ của chủ xe đi kèm (AI đọc lỗi): không cần giấy tờ', async () => {
      await expect(
        service.assertOverrideAllowed({
          direction: 'exit',
          context: { reason: GateOverrideReason.PLATE_UNREADABLE },
          hasCredential: true,
          ownerUserId: 42,
          operator: GUARD,
        }),
      ).resolves.toBeUndefined();
      expect(vehicleRepository.hasLockedCard).not.toHaveBeenCalled();
    });

    it('chủ xe đang khoá thẻ: bảo vệ bị chặn', async () => {
      vehicleRepository.hasLockedCard.mockResolvedValue(true);
      await expect(
        service.assertOverrideAllowed({
          direction: 'exit',
          context: {
            reason: GateOverrideReason.LOST_CARD,
            identityProof: OverrideIdentityProof.NATIONAL_ID,
          },
          hasCredential: false,
          ownerUserId: 42,
          operator: GUARD,
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('chủ xe đang khoá thẻ: quản trị viên được làm nhưng phải ghi cách xác minh', async () => {
      vehicleRepository.hasLockedCard.mockResolvedValue(true);
      const context = {
        reason: GateOverrideReason.LOST_CARD,
        identityProof: OverrideIdentityProof.NATIONAL_ID,
      };
      await expect(
        service.assertOverrideAllowed({
          direction: 'exit',
          context,
          hasCredential: false,
          ownerUserId: 42,
          operator: ADMIN,
        }),
      ).rejects.toThrow(GateAuditErrorMessage.ADMIN_NOTE_REQUIRED);

      await expect(
        service.assertOverrideAllowed({
          direction: 'exit',
          context: { ...context, note: 'Đã gọi chủ xe qua số đăng ký' },
          hasCredential: false,
          ownerUserId: 42,
          operator: ADMIN,
        }),
      ).resolves.toBeUndefined();
    });

    it('khách vãng lai ra (không có chủ): chỉ cần lý do', async () => {
      await expect(
        service.assertOverrideAllowed({
          direction: 'exit',
          context: { reason: GateOverrideReason.DEVICE_FAULT },
          hasCredential: false,
          ownerUserId: null,
          operator: GUARD,
        }),
      ).resolves.toBeUndefined();
    });
  });

  describe('recordOverride', () => {
    it('ghi người bấm, tên lúc đó, vai trò, lý do, giấy tờ, IP', async () => {
      await service.recordOverride({
        action: GateAuditAction.MANUAL_CHECKOUT,
        direction: 'exit',
        sessionId: 'session-1',
        plate: '59X1-123.45',
        cardUid: null,
        ownerUserId: 42,
        operator: GUARD,
        context: {
          reason: GateOverrideReason.LOST_CARD,
          identityProof: OverrideIdentityProof.STUDENT_CARD,
          note: '  ',
        },
      });
      expect(auditRepository.append).toHaveBeenCalledWith(
        expect.objectContaining({
          operatorUserId: 7,
          operatorName: 'Nguyễn Văn Bảo',
          operatorRole: 'security',
          reason: GateOverrideReason.LOST_CARD,
          identityProof: OverrideIdentityProof.STUDENT_CARD,
          note: null,
          ipAddress: '10.0.0.5',
        }),
      );
    });

    it('ghi hỏng: báo 503 để nơi gọi không mở barrier', async () => {
      auditRepository.append.mockRejectedValue(new Error('db down'));
      await expect(
        service.recordOverride({
          action: GateAuditAction.MANUAL_CHECKIN,
          direction: 'entry',
          sessionId: 's',
          plate: '59X1-123.45',
          cardUid: null,
          ownerUserId: null,
          operator: GUARD,
          context: { reason: GateOverrideReason.DEVICE_FAULT },
        }),
      ).rejects.toThrow(ServiceUnavailableException);
    });
  });

  describe('notifyOwnerOfManualExit', () => {
    it('báo chủ xe ai đã cho xe ra và lý do', () => {
      service.notifyOwnerOfManualExit(buildLog());
      expect(notificationService.send).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 42,
          title: 'Xe của bạn được cho ra bằng tay',
          body: expect.stringContaining(
            'bảo vệ Nguyễn Văn Bảo cho ra lúc 10:15, lý do: Khách mất hoặc quên thẻ',
          ),
        }),
      );
    });

    it('khách vãng lai: không có ai để báo', () => {
      service.notifyOwnerOfManualExit(buildLog({ ownerUserId: null }));
      expect(notificationService.send).not.toHaveBeenCalled();
    });
  });

  it('barrier mở không qua máy chủ: ghi nhật ký và báo quản trị viên', async () => {
    await service.recordLocalBarrierOpen('exit');
    expect(auditRepository.append).toHaveBeenCalledWith(
      expect.objectContaining({
        action: GateAuditAction.BARRIER_OPENED_LOCALLY,
        direction: 'exit',
        operatorUserId: null,
      }),
    );
    expect(notificationService.sendToRole).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'admin' }),
    );
  });
});

describe('verifyGateAuditChain', () => {
  function chain(count: number): ChainedGateAudit[] {
    const rows: ChainedGateAudit[] = [];
    let prevHash = GATE_AUDIT_GENESIS_HASH;
    for (let seq = 1; seq <= count; seq += 1) {
      const row = {
        id: String(seq),
        chainSeq: seq,
        prevHash,
        action: GateAuditAction.MANUAL_CHECKOUT,
        direction: 'exit',
        sessionId: `session-${seq}`,
        plate: '59X1-123.45',
        cardUid: null,
        ownerUserId: 42,
        operatorUserId: 7,
        operatorName: 'Nguyễn Văn Bảo',
        operatorRole: 'security',
        reason: GateOverrideReason.LOST_CARD,
        identityProof: OverrideIdentityProof.NATIONAL_ID,
        note: null,
        ipAddress: '10.0.0.5',
        occurredAt: new Date(Date.UTC(2026, 11, 17, 3, seq)),
      };
      const rowHash = computeGateAuditHash(row);
      rows.push({ ...row, rowHash });
      prevHash = rowHash;
    }
    return rows;
  }

  it('chuỗi nguyên vẹn', () => {
    expect(verifyGateAuditChain(chain(3))).toMatchObject({
      ok: true,
      checked: 3,
      headSeq: 3,
    });
  });

  it('sửa tên bảo vệ ở một dòng: lộ ngay dòng đó', () => {
    const rows = chain(3);
    rows[1] = { ...rows[1], operatorName: 'Người khác' };
    expect(verifyGateAuditChain(rows)).toMatchObject({
      ok: false,
      brokenAt: { chainSeq: 2, reason: 'nội dung dòng không khớp row_hash' },
    });
  });

  it('xoá một dòng ở giữa: lộ vì thiếu số thứ tự', () => {
    const rows = chain(3);
    rows.splice(1, 1);
    expect(verifyGateAuditChain(rows)).toMatchObject({
      ok: false,
      brokenAt: { chainSeq: 3 },
    });
  });
});
