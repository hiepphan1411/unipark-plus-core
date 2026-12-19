import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import { ReputationService } from '../../reputation/feature/reputation.service';
import { VIOLATION_LEVEL_TO_EVENT } from '../../reputation/util/reputation.constants';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import type { MonitorZone } from '../data-access/monitor-zone.entity';
import type {
  ParkingViolation,
  ViolationMeasurement,
} from '../data-access/parking-violation.entity';
import { ParkingViolationRepository } from '../data-access/parking-violation.repository';
import type { ReviewViolationDto } from '../dto/parking-violation.dto';
import { intersectionArea, polygonArea } from '../util/geometry.util';
import { cellLabel, type GridCell } from '../util/grid.util';
import {
  AUTO_PENALTY_TAG,
  LENIENCY_RESOLVED_LIMIT,
  LENIENCY_WINDOW_DAYS,
  type MonitorRules,
  OPEN_VIOLATION_STATUSES,
  ParkingMonitorErrorMessage,
  ParkingViolationStatus,
  RECIDIVISM_WINDOW_DAYS,
  ReviewAction,
  STALE_DEADLINE_MS,
  TrackState,
} from '../util/parking-monitor.constants';
import {
  levelPoints,
  resolveRules,
  toViolationDto,
  violationSummary,
} from '../util/parking-monitor.mapper';
import {
  adjustLevel,
  aggregateSamples,
  type ViolationLevel,
} from '../util/pdi.util';
import type { Track, TrackEvent } from '../util/tracker.util';
import { OwnerIdentifierService } from './owner-identifier.service';
import { ParkingMonitorGateway } from './parking-monitor.gateway';
import type { AiAnalysis, AiVehicle } from './surveillance-clients.service';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Những gì 1 lần phân tích vùng có trong tay - truyền xuống để xử lý sự kiện của tracker. */
export interface ZoneRunContext {
  zone: MonitorZone;
  rules: MonitorRules;
  cells: GridCell[];
  tracks: Track[];
  analysis: AiAnalysis;
  captured: Buffer;
  lowLight: boolean;
  now: number;
}

function measurementOf(
  track: Track,
  analysis: AiAnalysis,
): ViolationMeasurement | null {
  const vehicle: AiVehicle | undefined = analysis.vehicles.find(
    (v) =>
      v.center_cm[0] === track.center[0] && v.center_cm[1] === track.center[1],
  );
  const last = track.samples.at(-1);
  if (!vehicle?.metrics || !last) return null;
  return {
    dTheta: vehicle.metrics.d_theta,
    signedDev: vehicle.metrics.signed_dev,
    lateral: vehicle.metrics.lateral,
    outside: vehicle.metrics.outside,
    neighbor: vehicle.metrics.neighbor,
    aisle: vehicle.metrics.aisle,
    noParking: vehicle.metrics.no_parking,
    pdi: last.pdi,
    headingDeg: vehicle.heading_deg,
  };
}

function location(v: ParkingViolation, zone: MonitorZone): string {
  const where = `${zone.area?.name ?? ''} - ${zone.name}`.replace(/^ - /, '');
  return v.gridRow !== null && v.gridCol !== null
    ? `${where}, ${cellLabel(v.gridRow, v.gridCol)}`
    : where;
}

@Injectable()
export class ViolationLifecycleService {
  private readonly logger = new Logger(ViolationLifecycleService.name);

  constructor(
    private readonly violations: ParkingViolationRepository,
    private readonly identifier: OwnerIdentifierService,
    private readonly reputation: ReputationService,
    private readonly notifications: NotificationService,
    private readonly gateway: ParkingMonitorGateway,
    private readonly parameters: SystemParametersService,
  ) {}

  // #region Theo dõi xe trong vùng
  /**
   * Trước mỗi lần cập nhật tracker: lấy trạng thái thật của các vi phạm đang gắn với track
   * (bảo vệ có thể vừa duyệt/bỏ qua trên web) để track không mở lại vi phạm đã đóng.
   */
  async syncTracks(
    tracks: Track[],
  ): Promise<Map<string, ParkingViolationStatus>> {
    const ids = tracks
      .map((t) => t.violationId)
      .filter((id): id is string => !!id);
    const statuses = new Map<string, ParkingViolationStatus>();
    for (const id of ids) {
      const v = await this.violations.findById(id);
      if (v) statuses.set(id, v.status);
    }
    for (const track of tracks) {
      if (!track.violationId) continue;
      const status = statuses.get(track.violationId);
      if (
        status === ParkingViolationStatus.PENALIZED ||
        status === ParkingViolationStatus.DISMISSED
      ) {
        track.state = TrackState.CLOSED;
      } else if (
        status === ParkingViolationStatus.RESOLVED_BY_USER ||
        status === ParkingViolationStatus.VEHICLE_LEFT ||
        status === undefined
      ) {
        track.violationId = null;
        if (track.state === TrackState.CONFIRMED)
          track.state = TrackState.PARKED_OK;
      } else {
        track.state = TrackState.CONFIRMED;
      }
    }
    return statuses;
  }

  async handle(event: TrackEvent, ctx: ZoneRunContext): Promise<void> {
    try {
      if (event.type === 'CONFIRMED') await this.onConfirmed(event.track, ctx);
      else if (event.type === 'COMPLIANT')
        await this.onCompliant(event.track, ctx);
      else await this.onGone(event.track);
    } catch (error) {
      this.logger.error(
        `Xử lý sự kiện ${event.type} của track ${event.track.id} lỗi: ${(error as Error).message}`,
      );
    }
  }

  private async onConfirmed(track: Track, ctx: ZoneRunContext): Promise<void> {
    const { zone, rules } = ctx;
    const detected = measurementOf(track, ctx.analysis);
    const last = track.samples.at(-1);
    const identity = await this.identifier.identify(
      zone,
      track,
      rules,
      ctx.captured,
      ctx.lowLight,
    );
    const chosen = identity.chosen;
    const status = !chosen
      ? ParkingViolationStatus.PENDING_REVIEW
      : chosen.userId === null
        ? ParkingViolationStatus.UNIDENTIFIED
        : ParkingViolationStatus.WARNED;

    let graceMs = rules.graceSeconds * 1000;
    if (chosen?.userId) {
      const resolvedRecently = await this.violations.countByUserSince(
        chosen.userId,
        ParkingViolationStatus.RESOLVED_BY_USER,
        new Date(ctx.now - LENIENCY_WINDOW_DAYS * DAY_MS),
      );
      // Tự chỉnh nhiều lần liền thì rút ngắn ân hạn - tránh lợi dụng "cứ đậu bừa, bị nhắc mới chỉnh"
      if (resolvedRecently >= LENIENCY_RESOLVED_LIMIT) graceMs /= 2;
    }
    const now = new Date(ctx.now);
    const violation = await this.violations.create({
      zoneId: zone.id,
      trackId: track.id,
      cellIndex: track.cellIndex,
      gridRow: track.row,
      gridCol: track.col,
      status,
      reason: last?.reason ?? null,
      level: last?.level ?? null,
      metrics: { detected, final: null },
      parkingSessionId: chosen?.sessionId ?? null,
      vehicleId: chosen?.vehicleId ?? null,
      userId: chosen?.userId ?? null,
      plateText: chosen?.plate ?? identity.plateText,
      identifyConfidence: identity.confidence,
      identifyCandidates: identity.candidates,
      forcedByViolationId: this.findForcer(track, ctx),
      detectedAt: now,
      warnedAt: status === ParkingViolationStatus.UNIDENTIFIED ? null : now,
      deadlineAt:
        status === ParkingViolationStatus.UNIDENTIFIED
          ? null
          : new Date(ctx.now + graceMs),
      evidenceImage: ctx.analysis.overlay_image,
      evidenceBirdseye: ctx.analysis.birdseye_image,
      plateImage: identity.plateImage,
    });
    violation.zone = zone;
    track.violationId = violation.id;

    if (status === ParkingViolationStatus.WARNED) {
      await this.notifyWarning(violation, zone, Math.round(graceMs / 60000));
    }
    this.gateway.emitViolation(toViolationDto(violation));
    this.logger.log(
      `Vi phạm đậu xe ${violation.id} (${zone.code}/${track.id}) → ${status}, biển ${violation.plateText ?? '?'}`,
    );
  }

  /**
   * Xe B đậu lệch vì xe A ở ô bên cạnh (đến TRƯỚC, đang vi phạm) lấn sang ô của B quá ngưỡng
   * → B bị ép, trách nhiệm chính thuộc về A.
   */
  findForcer(track: Track, ctx: ZoneRunContext): string | null {
    const cell = ctx.cells.find((c) => c.index === track.cellIndex);
    if (!cell) return null;
    const cellArea = polygonArea(cell.polygon);
    for (const other of ctx.tracks) {
      if (
        other.id === track.id ||
        !other.violationId ||
        other.row !== track.row ||
        other.col === null ||
        track.col === null ||
        Math.abs(other.col - track.col) !== 1 ||
        other.firstSeenAt >= track.firstSeenAt
      ) {
        continue;
      }
      const intrusion =
        intersectionArea(other.footprint, cell.polygon) / cellArea;
      if (intrusion > ctx.rules.forcedOverlap) return other.violationId;
    }
    return null;
  }

  private async onCompliant(track: Track, ctx: ZoneRunContext): Promise<void> {
    if (!track.violationId) return;
    const v = await this.violations.findById(track.violationId);
    track.violationId = null;
    if (
      !v ||
      ![
        ...OPEN_VIOLATION_STATUSES,
        ParkingViolationStatus.UNIDENTIFIED,
      ].includes(v.status) ||
      v.metrics.final
    ) {
      return;
    }
    v.status = ParkingViolationStatus.RESOLVED_BY_USER;
    v.resolvedAt = new Date(ctx.now);
    v.finalImage = ctx.analysis.overlay_image;
    await this.violations.save(v);
    if (v.userId) {
      await this.safeNotify({
        userId: v.userId,
        type: NotificationType.PARKING_ALIGNMENT_RESOLVED,
        title: 'Xe đã đúng vị trí',
        body: 'Cảm ơn bạn đã chỉnh lại xe. Bạn không bị trừ điểm uy tín.',
        data: { parkingViolationId: v.id },
      });
    }
    this.gateway.emitViolation(toViolationDto(v));
  }

  private async onGone(track: Track): Promise<void> {
    if (!track.violationId) return;
    const v = await this.violations.findById(track.violationId);
    // Đã hết hạn (có kết quả chốt) mà còn chờ bảo vệ thì giữ nguyên để bảo vệ vẫn xử lý được
    if (!v || !OPEN_VIOLATION_STATUSES.includes(v.status) || v.metrics.final)
      return;
    v.status = ParkingViolationStatus.VEHICLE_LEFT;
    v.resolvedAt = new Date();
    await this.violations.save(v);
    this.gateway.emitViolation(toViolationDto(v));
  }
  // #endregion

  // #region Chốt vi phạm, trừ điểm
  async finalizeDue(ctx: ZoneRunContext): Promise<void> {
    const open = await this.violations.findOpenByZone(ctx.zone.id);
    for (const v of open) {
      if (!v.deadlineAt || v.deadlineAt.getTime() > ctx.now || v.metrics.final)
        continue;
      const track = ctx.tracks.find((t) => t.violationId === v.id);
      // Lần chụp này không thấy xe (có thể bị che) - chờ lần sau, tracker sẽ báo GONE nếu xe đã đi
      if (!track || track.missed > 0) continue;
      const since = (v.warnedAt ?? v.detectedAt).getTime();
      const samples = track.samples.filter((s) => s.reliable && s.t >= since);
      if (samples.length === 0) continue;
      await this.finalize(v, track, samples, ctx);
    }
  }

  private async finalize(
    v: ParkingViolation,
    track: Track,
    samples: Track['samples'],
    ctx: ZoneRunContext,
  ): Promise<void> {
    v.zone = ctx.zone;
    const agg = aggregateSamples(samples, ctx.rules);
    if (agg.level === 0) {
      await this.onCompliant(track, ctx);
      return;
    }
    const repeatOffender =
      v.userId !== null &&
      (await this.violations.countByUserSince(
        v.userId,
        ParkingViolationStatus.PENALIZED,
        new Date(ctx.now - RECIDIVISM_WINDOW_DAYS * DAY_MS),
      )) >= ctx.rules.recidivismCount;
    const level = adjustLevel(agg.level, {
      forced: v.forcedByViolationId !== null,
      repeatOffender,
    });
    v.metrics = {
      ...v.metrics,
      final: {
        pdi: Math.round(agg.pdi * 100) / 100,
        level,
        samples: samples.length,
      },
    };
    v.finalImage = ctx.analysis.overlay_image;
    v.reason = agg.reason ?? v.reason;
    v.level = level;

    if (level === 0) {
      v.status = ParkingViolationStatus.DISMISSED;
      v.resolvedAt = new Date(ctx.now);
      v.note = 'Miễn trừ điểm: bị xe ở ô bên cạnh (đến trước) lấn chỗ';
      track.state = TrackState.CLOSED;
    } else if (
      v.status === ParkingViolationStatus.WARNED &&
      v.userId !== null
    ) {
      if (await this.parameters.getBoolean(AUTO_PENALTY_TAG, false)) {
        await this.penalize(v, level, null);
        track.state = TrackState.CLOSED;
      } else {
        await this.sendToGuard(v, ctx.zone);
      }
    }
    await this.violations.save(v);
    this.gateway.emitViolation(toViolationDto(v));
  }

  private async sendToGuard(
    v: ParkingViolation,
    zone: MonitorZone,
  ): Promise<void> {
    v.status = ParkingViolationStatus.PENDING_REVIEW;
    v.reviewedBy = null;
    await this.safeNotify({
      userId: v.userId!,
      type: NotificationType.PARKING_ALIGNMENT_WARNING,
      title: 'Vi phạm đậu xe đang chờ bảo vệ xác nhận',
      body:
        `Đã hết thời gian chỉnh xe ${v.plateText ?? ''} tại ${location(v, zone)}. ` +
        'Bảo vệ sẽ xem ảnh rồi mới quyết định trừ điểm uy tín.',
      data: { parkingViolationId: v.id },
    });
  }

  private async penalize(
    v: ParkingViolation,
    level: ViolationLevel,
    actor: RequestUser | null,
  ): Promise<void> {
    if (!v.userId || level === 0) return;
    if (
      v.parkingSessionId &&
      (await this.violations.hasPenaltyForSession(v.parkingSessionId, v.id))
    ) {
      // Mỗi lượt gửi xe chỉ trừ điểm đậu lệch 1 lần
      v.status = ParkingViolationStatus.DISMISSED;
      v.resolvedAt = new Date();
      v.note = 'Không trừ thêm: lượt gửi xe này đã bị trừ điểm đậu sai vị trí';
      return;
    }
    const zone = v.zone;
    const note =
      `Giám sát đậu xe: ${violationSummary(v) ?? 'đậu sai vị trí'}` +
      (zone ? ` tại ${location(v, zone)}` : '') +
      (v.metrics.final ? ` (PDI ${v.metrics.final.pdi})` : '') +
      (v.forcedByViolationId ? '; đã giảm 1 mức do bị xe bên cạnh ép' : '');
    const evidence = v.finalImage ?? v.evidenceImage ?? null;

    if (actor) {
      // Bảo vệ đã xác nhận trực tiếp → ghi sự kiện, không cần phiếu duyệt lại
      const event = await this.reputation.ghiNhanSuKien({
        userId: v.userId,
        loaiSuKien: VIOLATION_LEVEL_TO_EVENT[level],
        cameraId: zone?.cameraId ?? undefined,
        anhMinhChung: evidence ?? undefined,
        ghiChu: note,
        nguoiXuLy: actor.userId,
      });
      v.reputationEventId = event.id;
    } else {
      const result = await this.reputation.recordSystemViolation({
        userId: v.userId,
        violationLevel: level,
        cameraId: zone?.cameraId ?? null,
        anhMinhChung: evidence,
        ghiChu: note,
      });
      v.reputationEventId = result.eventId;
      v.complaintId = result.complaintId;
    }
    v.status = ParkingViolationStatus.PENALIZED;
    v.resolvedAt = new Date();
  }
  // #endregion

  // #region Dọn dữ liệu
  async housekeeping(now: Date): Promise<void> {
    // Lấy rộng rồi lọc theo ngưỡng nhắc của từng vùng (mỗi vùng cấu hình khác nhau)
    for (const v of await this.violations.findDueReminders(now, 3600)) {
      const remainingMs =
        (v.deadlineAt?.getTime() ?? now.getTime()) - now.getTime();
      const rules = resolveRules(v.zone?.area, v.zone);
      if (
        rules.reminderBeforeSeconds <= 0 ||
        remainingMs > rules.reminderBeforeSeconds * 1000
      ) {
        continue;
      }
      v.remindedAt = now;
      await this.violations.save(v);
      if (v.userId && remainingMs > 0) {
        await this.safeNotify({
          userId: v.userId,
          type: NotificationType.PARKING_ALIGNMENT_WARNING,
          title: 'Sắp hết thời gian chỉnh xe',
          body: `Còn khoảng ${Math.max(1, Math.round(remainingMs / 60000))} phút. Xe ${v.plateText ?? ''} vẫn đang ${violationSummary(v) ?? 'đậu sai vị trí'}.`,
          data: {
            parkingViolationId: v.id,
            deadlineAt: v.deadlineAt?.toISOString() ?? '',
          },
        });
      }
    }

    // Hết hạn đã lâu mà camera không chụp được để chốt → không đủ bằng chứng, bỏ qua
    for (const v of await this.violations.findStaleOpen(
      new Date(now.getTime() - STALE_DEADLINE_MS),
    )) {
      if (v.metrics.final) continue;
      v.status = ParkingViolationStatus.DISMISSED;
      v.resolvedAt = now;
      v.note = 'Tự huỷ: camera không chụp được ảnh lúc hết thời gian ân hạn';
      await this.violations.save(v);
      this.gateway.emitViolation(toViolationDto(v));
    }
  }
  // #endregion

  // #region Bảo vệ duyệt vi phạm
  async review(
    id: string,
    dto: ReviewViolationDto,
    actor: RequestUser,
  ): Promise<ParkingViolation> {
    const v = await this.violations.findById(
      id,
      dto.action === ReviewAction.PENALIZE,
    );
    if (!v)
      throw new NotFoundException(
        ParkingMonitorErrorMessage.VIOLATION_NOT_FOUND,
      );
    const reviewable = [
      ParkingViolationStatus.PENDING_REVIEW,
      ParkingViolationStatus.UNIDENTIFIED,
      ParkingViolationStatus.WARNED,
    ];
    if (!reviewable.includes(v.status)) {
      throw new ConflictException(
        ParkingMonitorErrorMessage.VIOLATION_NOT_OPEN,
      );
    }
    if (dto.action === ReviewAction.PENALIZE)
      return this.confirmPenalty(v, dto, actor);

    v.reviewedBy = actor.userId;
    v.note = dto.note?.trim() || v.note;

    if (dto.action === ReviewAction.DISMISS) {
      v.status = ParkingViolationStatus.DISMISSED;
      v.resolvedAt = new Date();
      await this.violations.save(v);
      this.gateway.emitViolation(toViolationDto(v));
      if (v.userId && v.metrics.final) {
        await this.safeNotify({
          userId: v.userId,
          type: NotificationType.PARKING_ALIGNMENT_RESOLVED,
          title: 'Không bị trừ điểm uy tín',
          body: `Bảo vệ đã xem và bỏ qua vi phạm đậu xe ${v.plateText ?? ''}.`,
          data: { parkingViolationId: v.id },
        });
      }
      return v;
    }

    if (v.status === ParkingViolationStatus.WARNED) {
      throw new ConflictException(
        ParkingMonitorErrorMessage.VIOLATION_NOT_REVIEWABLE,
      );
    }
    await this.assignOwner(v, dto);

    const now = Date.now();
    const rules = resolveRules(v.zone?.area, v.zone);
    v.metrics = { ...v.metrics, final: null };
    v.status = ParkingViolationStatus.WARNED;
    v.warnedAt = new Date(now);
    v.deadlineAt = new Date(now + rules.graceSeconds * 1000);
    v.remindedAt = null;
    if (v.zone) {
      await this.notifyWarning(
        v,
        v.zone,
        Math.max(1, Math.round(rules.graceSeconds / 60)),
      );
    }
    await this.violations.save(v);
    this.gateway.emitViolation(toViolationDto(v));
    return v;
  }

  private async confirmPenalty(
    v: ParkingViolation,
    dto: ReviewViolationDto,
    actor: RequestUser,
  ): Promise<ParkingViolation> {
    const level = v.metrics.final?.level as ViolationLevel | undefined;
    if (
      v.status !== ParkingViolationStatus.PENDING_REVIEW ||
      !level ||
      v.userId === null
    ) {
      throw new ConflictException(
        ParkingMonitorErrorMessage.VIOLATION_NOT_FINALIZED,
      );
    }
    if (!(await this.violations.claimReview(v.id, actor.userId))) {
      throw new ConflictException(
        ParkingMonitorErrorMessage.VIOLATION_IN_REVIEW,
      );
    }
    v.reviewedBy = actor.userId;
    v.note = dto.note?.trim() || v.note;
    try {
      await this.penalize(v, level, actor);
    } catch (error) {
      await this.violations.releaseReview(v.id);
      throw error;
    }
    await this.violations.save(v);
    this.gateway.emitViolation(toViolationDto(v));
    return v;
  }

  private async assignOwner(
    v: ParkingViolation,
    dto: ReviewViolationDto,
  ): Promise<void> {
    if (dto.sessionId) {
      const session = await this.violations.findSession(dto.sessionId);
      if (!session)
        throw new NotFoundException(
          ParkingMonitorErrorMessage.SESSION_NOT_FOUND,
        );
      if (session.userId === null) {
        throw new BadRequestException(
          ParkingMonitorErrorMessage.SESSION_WITHOUT_USER,
        );
      }
      v.parkingSessionId = session.sessionId;
      v.vehicleId = session.vehicleId;
      v.userId = session.userId;
      v.plateText = session.plate;
      return;
    }
    if (dto.userId === undefined) {
      throw new BadRequestException(ParkingMonitorErrorMessage.OWNER_REQUIRED);
    }
    if (!(await this.violations.userExists(dto.userId))) {
      throw new NotFoundException(ParkingMonitorErrorMessage.OWNER_REQUIRED);
    }
    v.userId = dto.userId;
  }
  // #endregion

  // #region Thông báo
  private async notifyWarning(
    v: ParkingViolation,
    zone: MonitorZone,
    minutes: number,
  ): Promise<void> {
    if (!v.userId) return;
    const points = levelPoints(v.level);
    await this.safeNotify({
      userId: v.userId,
      type: NotificationType.PARKING_ALIGNMENT_WARNING,
      title: 'Xe của bạn đang đậu sai vị trí',
      body:
        `Xe ${v.plateText ?? ''} ${violationSummary(v) ?? 'đậu sai vị trí'} tại ${location(v, zone)}. ` +
        `Vui lòng chỉnh lại trong ${minutes} phút` +
        (points ? ` để không bị trừ ${Math.abs(points)} điểm uy tín.` : '.'),
      data: {
        parkingViolationId: v.id,
        deadlineAt: v.deadlineAt?.toISOString() ?? '',
      },
    });
  }

  private async safeNotify(
    params: Parameters<NotificationService['send']>[0],
  ): Promise<void> {
    try {
      await this.notifications.send(params);
    } catch (error) {
      this.logger.warn(
        `Gửi thông báo đậu xe thất bại: ${(error as Error).message}`,
      );
    }
  }
  // #endregion
}
