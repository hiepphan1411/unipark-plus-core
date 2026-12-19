import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { UserRepository } from '../../auth/data-access/user.repository';
import { UserRole } from '../../auth/util/auth.constants';
import { NotificationService } from '../../notification/feature/notification.service';
import {
  NotificationDelivery,
  NotificationType,
} from '../../notification/util/notification.constants';
import { LostVehicleReport } from '../data-access/lost-vehicle-report.entity';
import { LostVehicleReportEvent } from '../data-access/lost-vehicle-report-event.entity';
import {
  LostVehicleReportRepository,
  NewLostEvent,
} from '../data-access/lost-vehicle-report.repository';
import { ParkingSession } from '../data-access/parking-session.entity';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import type { GateAuditLogDto, GateOperator } from '../dto/gate-audit.dto';
import {
  CreateMyLostVehicleReportDto,
  CreateStaffLostVehicleReportDto,
  LostVehicleEventDto,
  LostVehicleReportDetailDto,
  LostVehicleReportDto,
  LostVehicleResolveOutcome,
  LostVehicleSessionDto,
  ResolveLostVehicleReportDto,
} from '../dto/lost-vehicle.dto';
import {
  GATE_AUDIT_ACTION_LABELS,
  GateAuditAction,
} from '../util/gate-audit.constants';
import {
  LOST_EVENT_LABELS,
  LOST_REPORT_EXIT_CHANNEL_LABELS,
  LOST_REPORT_RECENT_SESSIONS,
  LOST_REPORT_SESSION_STATE_LABELS,
  LOST_REPORT_STATUS_LABELS,
  LostReportExitChannel,
  LostReportSessionState,
  LostVehicleErrorMessage,
  LostVehicleEventAction,
  LostVehicleReportStatus,
  OPEN_LOST_REPORT_STATUSES,
  OWNER_HIDDEN_EVENTS,
} from '../util/lost-vehicle.constants';
import { CheckinStatus } from '../util/vehicle-checkin.constants';
import { normalizePlate } from '../util/plate-normalizer.util';
import { GateAuditService } from './gate-audit.service';

const UNIQUE_VIOLATION = '23505';

/**
 * Quy trình báo mất xe: chủ xe báo trên app (hoặc bảo vệ lập hộ) -> xe còn trong bãi thì giữ ngay
 * ở cổng ra -> bảo vệ nhận xử lý, ghi chú xác minh -> kết luận tìm thấy / xác nhận mất (admin).
 * Mỗi bước ghi vào dòng thời gian append-only và báo cho chủ xe.
 */
@Injectable()
export class LostVehicleService {
  private readonly logger = new Logger(LostVehicleService.name);

  constructor(
    private readonly reports: LostVehicleReportRepository,
    private readonly vehicleCheckinRepository: VehicleCheckinRepository,
    private readonly userRepository: UserRepository,
    private readonly notificationService: NotificationService,
    private readonly gateAuditService: GateAuditService,
  ) {}

  // #region Tạo báo mất (chủ xe, bảo vệ)
  async createForOwner(
    userId: number,
    dto: CreateMyLostVehicleReportDto,
  ): Promise<LostVehicleReportDto> {
    const vehicle = await this.vehicleCheckinRepository.findVehicleByIdForUser(
      dto.vehicleId,
      userId,
    );
    if (!vehicle) {
      throw new NotFoundException(LostVehicleErrorMessage.VEHICLE_NOT_OWNED);
    }
    const reporter = await this.userRepository.findById(userId);
    const report = await this.open({
      vehicleId: vehicle.id,
      plate: vehicle.plate,
      ownerUserId: userId,
      reporterUserId: userId,
      reporterName: reporter?.fullName ?? reporter?.email ?? null,
      reporterPhone: dto.contactPhone ?? reporter?.phoneNumber ?? null,
      description: dto.description,
      actor: { userId, name: reporter?.fullName ?? reporter?.email ?? null },
    });
    return this.toOwnerDto(report);
  }

  async createForStaff(
    operator: GateOperator,
    dto: CreateStaffLostVehicleReportDto,
  ): Promise<LostVehicleReportDetailDto> {
    const vehicle =
      await this.vehicleCheckinRepository.findVehicleByNormalizedPlateWithOwner(
        normalizePlate(dto.plate),
      );
    if (!vehicle) {
      throw new NotFoundException(LostVehicleErrorMessage.PLATE_NEVER_SEEN);
    }
    const ownerUserId =
      vehicle.user && !vehicle.user.isDelete ? (vehicle.userId ?? null) : null;
    const report = await this.open({
      vehicleId: vehicle.id,
      plate: vehicle.plate,
      ownerUserId,
      reporterUserId: null,
      reporterName: dto.reporterName,
      reporterPhone: dto.reporterPhone,
      description: dto.description,
      actor: {
        userId: operator.userId,
        name: await this.resolveName(operator.userId),
      },
    });
    return this.getDetail(report.id);
  }

  /**
   * Xác định xe đang ở đâu: còn phiên CHECKED_IN thì giữ xe; đã ra thì gắn lượt gần nhất làm bằng
   * chứng. Báo cho mọi bảo vệ và admin (push) vì đây là việc cần người tới ngay.
   */
  private async open(params: {
    vehicleId: number;
    plate: string;
    ownerUserId: number | null;
    reporterUserId: number | null;
    reporterName: string | null;
    reporterPhone: string | null;
    description: string;
    actor: { userId: number; name: string | null };
  }): Promise<LostVehicleReport> {
    if (await this.reports.findOpenByVehicle(params.vehicleId)) {
      throw new ConflictException(LostVehicleErrorMessage.ALREADY_OPEN);
    }
    const active =
      await this.vehicleCheckinRepository.findActiveSessionByVehicleId(
        params.vehicleId,
      );
    const latest = active
      ? null
      : (
          await this.vehicleCheckinRepository.findRecentSessionsByVehicleId(
            params.vehicleId,
            1,
          )
        )[0];
    const session = active ?? latest ?? null;
    const sessionState = active
      ? LostReportSessionState.IN_LOT
      : latest
        ? LostReportSessionState.LEFT
        : LostReportSessionState.NO_SESSION;

    const events: NewLostEvent[] = [
      {
        action: LostVehicleEventAction.CREATED,
        actorUserId: params.actor.userId,
        actorName: params.actor.name,
        note: params.reporterUserId
          ? 'Chủ xe báo qua ứng dụng'
          : 'Bảo vệ lập hộ tại chốt',
      },
    ];
    if (active) {
      events.push({
        action: LostVehicleEventAction.HOLD_PLACED,
        actorUserId: null,
        actorName: null,
        note: `Phiên ${active.id} - mọi lượt ra của xe bị chặn tới khi có kết luận`,
      });
    }

    let report: LostVehicleReport;
    try {
      report = await this.reports.create(
        {
          vehicleId: params.vehicleId,
          plate: params.plate,
          ownerUserId: params.ownerUserId,
          reporterUserId: params.reporterUserId,
          reporterName: params.reporterName,
          reporterPhone: params.reporterPhone,
          description: params.description,
          sessionId: session?.id ?? null,
          sessionState,
          holdActive: !!active,
          status: LostVehicleReportStatus.OPEN,
          assignedTo: null,
          assignedName: null,
          resolution: null,
          resolvedBy: null,
          resolvedAt: null,
        },
        events,
      );
    } catch (error) {
      // Hai người bấm báo cùng lúc - index một phần chỉ cho một vụ đang mở mỗi xe
      if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
        throw new ConflictException(LostVehicleErrorMessage.ALREADY_OPEN);
      }
      throw error;
    }

    const where = active
      ? 'Xe còn trong bãi, đã khoá cổng ra.'
      : latest?.exitTime
        ? `Xe đã ra lúc ${formatDateTime(latest.exitTime)}.`
        : 'Chưa có lượt gửi xe nào.';
    this.notifyStaff(
      `Báo mất xe ${report.plate} (${report.code})`,
      `${where} Người báo: ${report.reporterName ?? 'không rõ'}${report.reporterPhone ? `, ${report.reporterPhone}` : ''}.`,
      report,
    );
    if (report.ownerUserId && report.ownerUserId !== report.reporterUserId) {
      this.notifyOwner(
        report,
        `Bãi xe đã tiếp nhận báo mất xe ${report.plate}`,
        `Mã ${report.code}. ${where}`,
      );
    }
    this.logger.warn(
      `[LOST VEHICLE] ${report.code} xe ${report.plate}: ${sessionState}, hold=${report.holdActive}`,
    );
    return report;
  }
  // #endregion

  // #region Báo mất của tôi (app)
  async listMine(userId: number): Promise<LostVehicleReportDto[]> {
    const rows = await this.reports.listByReporterOrOwner(userId);
    const events = await this.eventsByReport(rows);
    const sessions = await this.sessionsById(rows);
    return rows.map((row) =>
      this.toDto(
        row,
        (events.get(row.id) ?? []).filter(
          (event) =>
            !OWNER_HIDDEN_EVENTS.includes(
              event.action as LostVehicleEventAction,
            ),
        ),
        sessions.get(row.sessionId ?? '') ?? null,
        new Map(),
      ),
    );
  }

  async cancelMine(userId: number, id: string): Promise<LostVehicleReportDto> {
    const report = await this.requireReport(id);
    if (report.reporterUserId !== userId && report.ownerUserId !== userId) {
      throw new NotFoundException(LostVehicleErrorMessage.REPORT_NOT_FOUND);
    }
    this.assertOpen(report);
    const name = await this.resolveName(userId);
    const wasHeld = report.holdActive;
    const saved = await this.reports.update(
      report,
      {
        status: LostVehicleReportStatus.CANCELLED,
        holdActive: false,
        resolution: 'Chủ xe huỷ báo mất',
        resolvedBy: userId,
        resolvedAt: new Date(),
      },
      [
        {
          action: LostVehicleEventAction.CANCELLED,
          actorUserId: userId,
          actorName: name,
          note: 'Chủ xe huỷ trên ứng dụng',
        },
        ...this.releaseEvent(report),
      ],
    );
    this.notifyStaff(
      `Chủ xe huỷ báo mất ${saved.plate} (${saved.code})`,
      wasHeld ? 'Cổng ra đã thôi giữ xe.' : 'Không cần xử lý thêm.',
      saved,
      { delivery: NotificationDelivery.INBOX },
    );
    return this.toOwnerDto(saved);
  }
  // #endregion

  // #region Xử lý báo mất (web)
  async list(status?: string): Promise<LostVehicleReportDto[]> {
    const rows = await this.reports.list(status);
    const sessions = await this.sessionsById(rows);
    return rows.map((row) =>
      this.toDto(row, [], sessions.get(row.sessionId ?? '') ?? null, new Map()),
    );
  }

  async countOpen(): Promise<number> {
    return this.reports.countOpen();
  }

  async getDetail(id: string): Promise<LostVehicleReportDetailDto> {
    const report = await this.requireReport(id);
    const [events, recent, owner] = await Promise.all([
      this.reports.findEvents([report.id]),
      this.vehicleCheckinRepository.findRecentSessionsByVehicleId(
        report.vehicleId,
        LOST_REPORT_RECENT_SESSIONS,
      ),
      report.ownerUserId
        ? this.userRepository.findById(report.ownerUserId)
        : Promise.resolve(null),
    ]);
    const evidenceSession = report.sessionId
      ? (recent.find((s) => s.id === report.sessionId) ??
        (await this.vehicleCheckinRepository.findSessionById(report.sessionId)))
      : null;
    const sessionIds = [
      ...new Set([
        ...recent.map((s) => s.id),
        ...(evidenceSession ? [evidenceSession.id] : []),
      ]),
    ];
    const audits = await this.gateAuditService.findForSessions(sessionIds);

    const base = this.toDto(report, events, evidenceSession, audits);
    return {
      ...base,
      owner:
        owner && !owner.isDelete
          ? {
              id: owner.id,
              fullName: owner.fullName,
              email: owner.email,
              phoneNumber: owner.phoneNumber,
            }
          : null,
      evidence: evidenceSession
        ? {
            ...toSessionDto(evidenceSession, audits),
            entryImage: toImageSrc(evidenceSession.entryImage ?? null),
            exitImage: toImageSrc(evidenceSession.exitImage ?? null),
            gateOverrides: audits.get(evidenceSession.id) ?? [],
          }
        : null,
      recentSessions: recent.map((s) => toSessionDto(s, audits)),
    };
  }

  async assign(
    id: string,
    operator: GateOperator,
  ): Promise<LostVehicleReportDetailDto> {
    const report = await this.requireReport(id);
    this.assertOpen(report);
    const name = await this.resolveName(operator.userId);
    const saved = await this.reports.update(
      report,
      {
        status: LostVehicleReportStatus.INVESTIGATING,
        assignedTo: operator.userId,
        assignedName: name,
      },
      [
        {
          action: LostVehicleEventAction.ASSIGNED,
          actorUserId: operator.userId,
          actorName: name,
        },
      ],
    );
    this.notifyOwner(
      saved,
      `Báo mất xe ${saved.plate}: đang xác minh`,
      `Bảo vệ ${name ?? ''} đã nhận xử lý mã ${saved.code}. Bãi xe sẽ liên hệ lại với bạn.`,
    );
    this.notifyStaff(
      `${saved.code}: ${name ?? 'bảo vệ'} nhận xử lý`,
      saved.plate,
      saved,
      { delivery: NotificationDelivery.LIVE },
    );
    return this.getDetail(saved.id);
  }

  async addNote(
    id: string,
    operator: GateOperator,
    note: string,
  ): Promise<LostVehicleReportDetailDto> {
    const report = await this.requireReport(id);
    this.assertOpen(report);
    await this.reports.addEvent(report.id, {
      action: LostVehicleEventAction.NOTE,
      actorUserId: operator.userId,
      actorName: await this.resolveName(operator.userId),
      note,
    });
    this.notifyStaff(`${report.code}: có ghi chú mới`, report.plate, report, {
      delivery: NotificationDelivery.LIVE,
    });
    return this.getDetail(report.id);
  }

  async resolve(
    id: string,
    operator: GateOperator,
    dto: ResolveLostVehicleReportDto,
  ): Promise<LostVehicleReportDetailDto> {
    const report = await this.requireReport(id);
    this.assertOpen(report);
    const confirmLost =
      dto.outcome === LostVehicleResolveOutcome.CONFIRMED_LOST;
    // Xác nhận mất kéo theo bồi thường, báo công an - không để một bảo vệ tự kết luận
    if (confirmLost && operator.role !== UserRole.ADMIN) {
      throw new ForbiddenException(
        LostVehicleErrorMessage.CONFIRM_LOST_ADMIN_ONLY,
      );
    }
    const name = await this.resolveName(operator.userId);
    const status = confirmLost
      ? LostVehicleReportStatus.CONFIRMED_LOST
      : LostVehicleReportStatus.FOUND;
    const saved = await this.reports.update(
      report,
      {
        status,
        holdActive: false,
        resolution: dto.resolution,
        resolvedBy: operator.userId,
        resolvedAt: new Date(),
        assignedTo: report.assignedTo ?? operator.userId,
        assignedName: report.assignedName ?? name,
      },
      [
        {
          action: confirmLost
            ? LostVehicleEventAction.CONFIRMED_LOST
            : LostVehicleEventAction.FOUND,
          actorUserId: operator.userId,
          actorName: name,
          note: dto.resolution,
        },
        ...this.releaseEvent(report),
      ],
    );
    this.notifyOwner(
      saved,
      confirmLost
        ? `Báo mất xe ${saved.plate}: xác nhận mất xe`
        : `Báo mất xe ${saved.plate}: đã tìm thấy xe`,
      `${dto.resolution}${confirmLost ? ' Bãi xe sẽ liên hệ để làm thủ tục tiếp theo.' : ''}`,
    );
    this.notifyStaff(
      `${saved.code}: ${LOST_REPORT_STATUS_LABELS[status]}`,
      `${saved.plate}, ${name ?? ''}: ${dto.resolution}`,
      saved,
      { delivery: NotificationDelivery.INBOX },
    );
    return this.getDetail(saved.id);
  }
  // #endregion

  // #region Giữ xe ở cổng
  /** Gọi ở mọi đường ra - có vụ đang giữ thì nơi gọi phải từ chối lượt ra. */
  findActiveHold(sessionId: string): Promise<LostVehicleReport | null> {
    return this.reports.findActiveHold(sessionId);
  }

  /**
   * Có người đang lấy chiếc xe bị báo mất: ghi vào dòng thời gian và báo ngay mọi bảo vệ, admin.
   * Cổng chỉ hiện "liên hệ bảo vệ", cố ý không cho người lấy xe biết xe đang bị báo mất.
   */
  async recordBlockedExit(
    report: LostVehicleReport,
    channel: LostReportExitChannel,
    detail?: { operatorUserId?: number; plate?: string | null },
  ): Promise<void> {
    const operatorName = detail?.operatorUserId
      ? await this.resolveName(detail.operatorUserId)
      : null;
    const how = LOST_REPORT_EXIT_CHANNEL_LABELS[channel];
    try {
      await this.reports.addEvent(report.id, {
        action: LostVehicleEventAction.EXIT_BLOCKED,
        actorUserId: detail?.operatorUserId ?? null,
        actorName: operatorName,
        note: `Có lượt lấy xe bằng ${how}${detail?.plate ? `, biển đọc được ${detail.plate}` : ''} - đã chặn`,
      });
    } catch (error) {
      this.logger.error(
        `Ghi lượt chặn xe ${report.code} thất bại: ${(error as Error).message}`,
      );
    }
    this.notifyStaff(
      `Có người đang lấy xe báo mất ${report.plate}`,
      `Mã ${report.code}: lượt ra bằng ${how}${operatorName ? ` (${operatorName})` : ''} vừa bị chặn ở cổng ra. Tới cổng ra kiểm tra ngay.`,
      report,
      { urgent: true },
    );
  }

  private releaseEvent(report: LostVehicleReport): NewLostEvent[] {
    return report.holdActive
      ? [
          {
            action: LostVehicleEventAction.HOLD_RELEASED,
            actorUserId: null,
            actorName: null,
          },
        ]
      : [];
  }
  // #endregion

  // #region Hàm phụ
  private assertOpen(report: LostVehicleReport): void {
    if (
      !OPEN_LOST_REPORT_STATUSES.includes(
        report.status as LostVehicleReportStatus,
      )
    ) {
      throw new BadRequestException(LostVehicleErrorMessage.REPORT_CLOSED);
    }
  }

  private async requireReport(id: string): Promise<LostVehicleReport> {
    const report = await this.reports.findById(id);
    if (!report) {
      throw new NotFoundException(LostVehicleErrorMessage.REPORT_NOT_FOUND);
    }
    return report;
  }

  private async resolveName(userId: number): Promise<string | null> {
    const user = await this.userRepository.findById(userId);
    return user?.fullName ?? user?.email ?? null;
  }
  // #endregion

  // #region Thông báo
  private notifyOwner(
    report: LostVehicleReport,
    title: string,
    body: string,
  ): void {
    const targets = new Set(
      [report.ownerUserId, report.reporterUserId].filter(
        (id): id is number => id !== null,
      ),
    );
    for (const userId of targets) {
      void this.notificationService.send({
        userId,
        type: NotificationType.LOST_VEHICLE_REPORT_UPDATED,
        title,
        body,
        data: { reportId: report.id, code: report.code },
      });
    }
  }

  /**
   * Báo bảo vệ, admin. PUSH cho việc phải tới ngay (vụ mới, có người lấy xe đang giữ); LIVE cho
   * cập nhật thường để màn web của người khác tự làm mới, không thêm thông báo.
   */
  private notifyStaff(
    title: string,
    body: string,
    report: LostVehicleReport,
    options: { delivery?: NotificationDelivery; urgent?: boolean } = {},
  ): void {
    for (const role of [UserRole.SECURITY, UserRole.ADMIN]) {
      void this.notificationService
        .sendToRole({
          role,
          type: NotificationType.LOST_VEHICLE_REPORT_UPDATED,
          title,
          body,
          delivery: options.delivery ?? NotificationDelivery.PUSH,
          data: {
            reportId: report.id,
            code: report.code,
            ...(options.urgent ? { severity: 'urgent' } : {}),
          },
        })
        .catch((error: Error) =>
          this.logger.error(`Báo bảo vệ thất bại: ${error.message}`),
        );
    }
  }
  // #endregion

  // #region Chuyển sang DTO
  private async eventsByReport(
    rows: LostVehicleReport[],
  ): Promise<Map<string, LostVehicleReportEvent[]>> {
    const events = await this.reports.findEvents(rows.map((r) => r.id));
    const map = new Map<string, LostVehicleReportEvent[]>();
    for (const event of events) {
      const list = map.get(event.reportId) ?? [];
      list.push(event);
      map.set(event.reportId, list);
    }
    return map;
  }

  private async sessionsById(
    rows: LostVehicleReport[],
  ): Promise<Map<string, ParkingSession>> {
    const map = new Map<string, ParkingSession>();
    for (const row of rows) {
      if (row.sessionId && !map.has(row.sessionId)) {
        const session = await this.vehicleCheckinRepository.findSessionById(
          row.sessionId,
        );
        if (session) map.set(session.id, session);
      }
    }
    return map;
  }

  private async toOwnerDto(
    report: LostVehicleReport,
  ): Promise<LostVehicleReportDto> {
    const events = (await this.reports.findEvents([report.id])).filter(
      (event) =>
        !OWNER_HIDDEN_EVENTS.includes(event.action as LostVehicleEventAction),
    );
    const session = report.sessionId
      ? await this.vehicleCheckinRepository.findSessionById(report.sessionId)
      : null;
    return this.toDto(report, events, session, new Map());
  }

  private toDto(
    report: LostVehicleReport,
    events: LostVehicleReportEvent[],
    session: ParkingSession | null,
    audits: Map<string, GateAuditLogDto[]>,
  ): LostVehicleReportDto {
    const status = report.status as LostVehicleReportStatus;
    const sessionState = report.sessionState as LostReportSessionState;
    return {
      id: report.id,
      code: report.code,
      plate: report.plate,
      status,
      statusLabel: LOST_REPORT_STATUS_LABELS[status] ?? report.status,
      sessionState,
      sessionStateLabel:
        LOST_REPORT_SESSION_STATE_LABELS[sessionState] ?? report.sessionState,
      holdActive: report.holdActive,
      description: report.description,
      reporterName: report.reporterName,
      reporterPhone: report.reporterPhone,
      reportedViaApp: report.reporterUserId !== null,
      assignedName: report.assignedName,
      resolution: report.resolution,
      resolvedAt: report.resolvedAt ? report.resolvedAt.toISOString() : null,
      createdAt: new Date(report.createdAt).toISOString(),
      updatedAt: new Date(report.updatedAt).toISOString(),
      session: session ? toSessionDto(session, audits) : null,
      events: events.map(toEventDto),
    };
  }
  // #endregion
}

// #region Hàm phụ ngoài class
function toEventDto(event: LostVehicleReportEvent): LostVehicleEventDto {
  const action = event.action as LostVehicleEventAction;
  return {
    id: String(event.id),
    action,
    actionLabel: LOST_EVENT_LABELS[action] ?? event.action,
    actorName: event.actorName,
    note: event.note,
    createdAt: new Date(event.createdAt).toISOString(),
  };
}

/** Xe vào, ra bằng cách nào - bảo vệ cần thấy ngay lượt ra cuối có phải chính chủ hay không. */
function toSessionDto(
  session: ParkingSession,
  audits: Map<string, GateAuditLogDto[]>,
): LostVehicleSessionDto {
  const logs = audits.get(session.id) ?? [];
  const entryLog = logs.find((log) => log.direction === 'entry');
  const exitLog = logs.find((log) => log.direction === 'exit');
  const credential = session.cardUid
    ? session.cardUid.startsWith('PHONE-')
      ? 'chạm điện thoại của chủ xe'
      : `thẻ RFID ${session.cardUid}`
    : null;

  const describeLog = (log: GateAuditLogDto) =>
    log.action === GateAuditAction.MANUAL_CHECKIN ||
    log.action === GateAuditAction.MANUAL_CHECKOUT
      ? `${GATE_AUDIT_ACTION_LABELS[log.action]}, ${log.operatorName ?? 'không rõ'}${log.reasonLabel ? `, ${log.reasonLabel}` : ''}`
      : (GATE_AUDIT_ACTION_LABELS[log.action] ?? log.action);

  const entryMethod = entryLog
    ? describeLog(entryLog)
    : credential
      ? capitalize(credential)
      : session.userId
        ? 'Không có thẻ'
        : 'Khách vãng lai';

  let exitMethod: string | null = null;
  if (session.exitTime) {
    exitMethod = exitLog
      ? describeLog(exitLog)
      : session.userId
        ? 'Thẻ hoặc điện thoại của chủ xe, AI khớp biển số'
        : `Khách vãng lai, đối chiếu khuôn mặt${session.faceMatchScore != null ? ` (điểm ${Number(session.faceMatchScore).toFixed(2)})` : ''}`;
  }

  return {
    id: session.id,
    status: session.status,
    entryPlate: session.entryPlate,
    exitPlate: session.exitPlate ?? null,
    entryTime: new Date(session.entryTime).toISOString(),
    exitTime: session.exitTime
      ? new Date(session.exitTime).toISOString()
      : null,
    entryMethod,
    exitMethod: session.status === CheckinStatus.CHECKED_IN ? null : exitMethod,
  };
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Ảnh có thể là URL, data URI hoặc base64 trần - quy về dạng <img src>
function toImageSrc(value: string | null): string | null {
  if (!value) return null;
  if (/^(https?:|data:|\/)/.test(value)) return value;
  return `data:image/jpeg;base64,${value}`;
}

function formatDateTime(date: Date): string {
  return new Date(date).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  });
}
// #endregion
