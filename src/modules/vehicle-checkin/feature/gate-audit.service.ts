import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { UserRepository } from '../../auth/data-access/user.repository';
import { UserRole } from '../../auth/util/auth.constants';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import { GateAuditLog } from '../data-access/gate-audit-log.entity';
import { GateAuditLogRepository } from '../data-access/gate-audit-log.repository';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import type { GateDirection } from '../dto/gate-monitor-event.dto';
import {
  GateAuditChainStatusDto,
  GateAuditLogDto,
  GateAuditQueryDto,
  GateOperator,
  GateOverrideContextDto,
} from '../dto/gate-audit.dto';
import {
  GATE_OVERRIDE_REASON_LABELS,
  GateAuditAction,
  GateAuditErrorMessage,
  GateOverrideReason,
  OVERRIDE_NOTE_MIN_LENGTH,
} from '../util/gate-audit.constants';
import { toGateAuditLogDto } from '../util/gate-audit.mapper';
import { plateKey } from '../util/plate-normalizer.util';

const DEFAULT_LIST_LIMIT = 200;

export interface OverrideCheck {
  direction: GateDirection;
  context: GateOverrideContextDto;
  /** Lượt này có thẻ/điện thoại hợp lệ của chủ xe đi kèm (AI đọc lỗi) hay chỉ có biển số */
  hasCredential: boolean;
  ownerUserId: number | null;
  operator: GateOperator;
}

export interface OverrideRecord {
  action: GateAuditAction.MANUAL_CHECKIN | GateAuditAction.MANUAL_CHECKOUT;
  direction: GateDirection;
  sessionId: string | null;
  plate: string;
  cardUid: string | null;
  ownerUserId: number | null;
  operator: GateOperator;
  context: GateOverrideContextDto;
}

/**
 * Trả lời câu "bảo vệ cho người lạ lấy xe thì sao": mọi lượt cổng mở không qua luồng tự động đều
 * ghi ai bấm, lý do, giấy tờ đã đối chiếu, IP vào nhật ký nối chuỗi băm (không sửa/xoá được), và
 * chủ xe được báo ngay khi xe của mình được cho ra bằng tay.
 */
@Injectable()
export class GateAuditService {
  private readonly logger = new Logger(GateAuditService.name);
  constructor(
    private readonly auditRepository: GateAuditLogRepository,
    private readonly vehicleCheckinRepository: VehicleCheckinRepository,
    private readonly userRepository: UserRepository,
    private readonly notificationService: NotificationService,
  ) {}

  // #region Kiểm tra quyền xử lý tay
  /** Chạy TRƯỚC khi đụng vào phiên gửi xe - sai luật thì không có gì thay đổi. */
  async assertOverrideAllowed(check: OverrideCheck): Promise<void> {
    const { context, operator } = check;
    const note = context.note?.trim() ?? '';
    if (
      context.reason === GateOverrideReason.OTHER &&
      note.length < OVERRIDE_NOTE_MIN_LENGTH
    ) {
      throw new BadRequestException(GateAuditErrorMessage.NOTE_REQUIRED);
    }

    // Chỉ lượt ra của xe đã đăng ký mà không có thẻ/điện thoại mới là chỗ lấy nhầm xe được
    if (
      check.direction !== 'exit' ||
      check.hasCredential ||
      !check.ownerUserId
    ) {
      return;
    }
    if (!context.identityProof) {
      throw new BadRequestException(
        GateAuditErrorMessage.IDENTITY_PROOF_REQUIRED,
      );
    }
    if (await this.vehicleCheckinRepository.hasLockedCard(check.ownerUserId)) {
      if (operator.role !== UserRole.ADMIN) {
        throw new ForbiddenException(GateAuditErrorMessage.OWNER_CARD_LOCKED);
      }
      if (note.length < OVERRIDE_NOTE_MIN_LENGTH) {
        throw new BadRequestException(
          GateAuditErrorMessage.ADMIN_NOTE_REQUIRED,
        );
      }
    }
  }
  // #endregion

  // #region Ghi nhật ký cổng
  /** Ghi được thì mới làm tiếp - không ghi được nhật ký thì không mở barrier. */
  async recordOverride(record: OverrideRecord): Promise<GateAuditLog> {
    const operatorName = await this.resolveOperatorName(record.operator.userId);
    try {
      return await this.auditRepository.append({
        action: record.action,
        direction: record.direction,
        sessionId: record.sessionId,
        plate: record.plate,
        cardUid: record.cardUid,
        ownerUserId: record.ownerUserId,
        operatorUserId: record.operator.userId,
        operatorName,
        operatorRole: record.operator.role,
        reason: record.context.reason,
        identityProof: record.context.identityProof ?? null,
        note: record.context.note?.trim() || null,
        ipAddress: record.operator.ipAddress,
      });
    } catch (error) {
      this.logger.error(
        `Ghi nhật ký can thiệp cổng thất bại: ${(error as Error).message}`,
      );
      throw new ServiceUnavailableException(
        GateAuditErrorMessage.AUDIT_WRITE_FAILED,
      );
    }
  }

  /**
   * Nút khẩn cấp bấm nhanh: BE tự đọc biển và mở. Không biết ai bấm (nút vật lý ở chốt) nên
   * operator để trống. Luồng MQTT không có ai để báo lỗi - ghi hỏng thì chỉ log.
   */
  async recordEmergencyScan(params: {
    direction: GateDirection;
    sessionId: string;
    plate: string;
    ownerUserId: number | null;
  }): Promise<GateAuditLog | null> {
    try {
      return await this.auditRepository.append({
        action:
          params.direction === 'entry'
            ? GateAuditAction.EMERGENCY_SCAN_CHECKIN
            : GateAuditAction.EMERGENCY_SCAN_CHECKOUT,
        direction: params.direction,
        sessionId: params.sessionId,
        plate: params.plate,
        cardUid: null,
        ownerUserId: params.ownerUserId,
        operatorUserId: null,
        operatorName: null,
        operatorRole: null,
        reason: GateOverrideReason.DEVICE_FAULT,
        identityProof: null,
        note: 'Bấm nhanh nút khẩn cấp ở chốt bảo vệ, AI đọc biển số từ camera cổng',
        ipAddress: null,
      });
    } catch (error) {
      this.logger.error(
        `Ghi nhật ký nút khẩn cấp thất bại: ${(error as Error).message}`,
      );
      return null;
    }
  }

  /**
   * Chủ xe biết ngay khi xe mình được cho ra không bằng thẻ/điện thoại của chính họ - nếu không
   * phải họ thì báo bãi xe trong lúc xe còn gần, và bảo vệ biết trước là sẽ bị chủ xe đối chiếu.
   */
  notifyOwnerOfManualExit(log: GateAuditLog): void {
    if (!log.ownerUserId) {
      return;
    }
    const who = log.operatorName
      ? `bảo vệ ${log.operatorName}`
      : 'nút khẩn cấp ở chốt bảo vệ';
    const reason = log.reason
      ? (GATE_OVERRIDE_REASON_LABELS[log.reason as GateOverrideReason] ??
        log.reason)
      : null;
    void this.notificationService.send({
      userId: log.ownerUserId,
      type: NotificationType.CHECKOUT_SUCCESS,
      title: 'Xe của bạn được cho ra bằng tay',
      body:
        `Xe ${log.plate ?? ''} được ${who} cho ra lúc ${formatClock(log.occurredAt)}` +
        `${reason ? `, lý do: ${reason}` : ''}. Nếu không phải bạn lấy xe, báo ngay cho bãi xe.`,
      data: {
        ...(log.sessionId ? { sessionId: log.sessionId } : {}),
        auditId: String(log.id),
      },
    });
  }

  /**
   * Firmware giữ nút khẩn cấp 3 giây là mở barrier tại chỗ, không hỏi máy chủ. Không sửa firmware:
   * xe qua xong firmware vẫn báo CLOSED, và lượt mở tại chỗ không có sessionId (mọi lệnh OPEN của
   * máy chủ đều kèm sessionId) - máy chủ ghi nhật ký và báo quản trị viên từ tín hiệu đó.
   * Giới hạn: lúc mất mạng firmware không gửi được gì - phải đối soát bằng sổ trực.
   */
  async recordLocalBarrierOpen(direction: GateDirection): Promise<void> {
    const gateLabel = direction === 'entry' ? 'cổng vào' : 'cổng ra';
    try {
      const log = await this.auditRepository.append({
        action: GateAuditAction.BARRIER_OPENED_LOCALLY,
        direction,
        sessionId: null,
        plate: null,
        cardUid: null,
        ownerUserId: null,
        operatorUserId: null,
        operatorName: null,
        operatorRole: null,
        reason: null,
        identityProof: null,
        note: `Barrier ${gateLabel} mở mà máy chủ không ra lệnh (giữ nút khẩn cấp 3 giây)`,
        ipAddress: null,
      });
      this.logger.warn(
        `[GATE AUDIT] Barrier ${gateLabel} mở không qua máy chủ, nhật ký #${log.chainSeq}`,
      );
      void this.notificationService.sendToRole({
        role: UserRole.ADMIN,
        type: NotificationType.SYSTEM_ANNOUNCEMENT,
        title: `Barrier ${gateLabel} vừa mở bằng tay`,
        body: `Lúc ${formatClock(log.occurredAt)} barrier ${gateLabel} mở bằng nút khẩn cấp, không có lượt gửi xe nào đi kèm. Kiểm tra camera và sổ trực.`,
        data: { auditId: String(log.id) },
      });
    } catch (error) {
      this.logger.error(
        `Ghi nhật ký barrier mở tại chỗ thất bại: ${(error as Error).message}`,
      );
    }
  }
  // #endregion

  // #region Xem nhật ký, kiểm chuỗi băm
  async list(query: GateAuditQueryDto): Promise<GateAuditLogDto[]> {
    const rows = await this.auditRepository.list({
      action: query.action,
      operatorUserId: query.operatorUserId,
      plate: query.plate ? plateKey(query.plate) : undefined,
      from: query.from,
      to: query.to,
      limit: query.limit ?? DEFAULT_LIST_LIMIT,
    });
    return rows.map(toGateAuditLogDto);
  }

  async findForSessions(
    sessionIds: readonly string[],
  ): Promise<Map<string, GateAuditLogDto[]>> {
    const rows = await this.auditRepository.findBySessionIds(sessionIds);
    const bySession = new Map<string, GateAuditLogDto[]>();
    for (const row of rows) {
      if (!row.sessionId) continue;
      const list = bySession.get(row.sessionId) ?? [];
      list.push(toGateAuditLogDto(row));
      bySession.set(row.sessionId, list);
    }
    return bySession;
  }

  async verify(): Promise<GateAuditChainStatusDto> {
    const result = await this.auditRepository.verifyChain();
    return {
      ok: result.ok,
      checked: result.checked,
      headSeq: result.headSeq,
      headHash: result.headHash,
      brokenAt: result.brokenAt ?? null,
      verifiedAt: new Date().toISOString(),
    };
  }
  // #endregion

  // #region Hàm phụ
  private async resolveOperatorName(userId: number): Promise<string | null> {
    const user = await this.userRepository.findById(userId);
    return user?.fullName ?? user?.email ?? null;
  }
  // #endregion
}

// Giờ Việt Nam cố định - server có thể chạy ở múi giờ UTC
function formatClock(date: Date): string {
  return new Date(date).toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  });
}
