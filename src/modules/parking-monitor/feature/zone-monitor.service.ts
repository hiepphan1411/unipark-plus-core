import { Injectable, Logger } from '@nestjs/common';
import { MonitorStateRepository } from '../data-access/monitor-state.repository';
import type { MonitorZone } from '../data-access/monitor-zone.entity';
import { ParkingConfigRepository } from '../data-access/parking-config.repository';
import type {
  SnapshotCellDto,
  SnapshotVehicleDto,
  ZoneAlertDto,
  ZoneSnapshotDto,
} from '../dto/zone-snapshot.dto';
import { intersectionArea, polygonArea } from '../util/geometry.util';
import { buildCells, type GridCell } from '../util/grid.util';
import {
  CellState,
  CONSENSUS_MIN_VEHICLES,
  CONSENSUS_SHARE,
  DetectorMode,
  MOTION_RECENT_MS,
  type MonitorRules,
  ParkingViolationStatus,
  TrackState,
} from '../util/parking-monitor.constants';
import { resolveRules } from '../util/parking-monitor.mapper';
import { evaluatePdi } from '../util/pdi.util';
import { type Detection, type Track, updateTracks } from '../util/tracker.util';
import { ParkingMonitorGateway } from './parking-monitor.gateway';
import {
  type AiAnalysis,
  type AiCellConfig,
  type AiZoneConfig,
  ParkingAiClient,
  SurveillanceCameraClient,
} from './surveillance-clients.service';
import { ViolationLifecycleService } from './violation-lifecycle.service';

export type RunReason = 'schedule' | 'motion' | 'manual' | 'recheck';

// Ảnh tối hơn mức này (0..1) thì lần chụp sau bật đèn flash của ESP32-CAM
const LOW_LIGHT_BRIGHTNESS = 0.22;

export function toAiCells(cells: GridCell[]): AiCellConfig[] {
  return cells.map((c) => ({
    index: c.index,
    row: c.row,
    col: c.col,
    polygon: c.polygon,
    heading_deg: c.headingDeg,
    disabled: c.disabled,
  }));
}

export function toAiZoneConfig(
  zone: MonitorZone,
  cells: GridCell[],
  rules: MonitorRules,
  returnOverlay: boolean,
): AiZoneConfig {
  return {
    image_quad: zone.imageQuad ?? [],
    length_cm: zone.lengthCm,
    depth_cm: zone.depthCm,
    cells: toAiCells(cells),
    vehicle_length_cm: zone.vehicleLengthCm,
    vehicle_width_cm: zone.vehicleWidthCm,
    camera_foot_cm: zone.cameraFootCm,
    detector: zone.detector,
    angle_gain: zone.angleGain,
    angle_tolerance_deg: rules.angleToleranceDeg,
    return_overlay: returnOverlay,
    blur_faces: true,
  };
}

function toDetections(analysis: AiAnalysis, rules: MonitorRules): Detection[] {
  return analysis.vehicles.map((v) => {
    const metrics = v.metrics
      ? {
          dTheta: v.metrics.d_theta,
          signedDev: v.metrics.signed_dev,
          lateral: v.metrics.lateral,
          outside: v.metrics.outside,
          neighbor: v.metrics.neighbor,
          aisle: v.metrics.aisle,
          noParking: v.metrics.no_parking,
        }
      : null;
    // Xe nằm hẳn ngoài lưới (không gán được ô) vẫn theo dõi, nhưng chỉ coi là lấn lối đi
    const pdi = metrics
      ? evaluatePdi(metrics, rules)
      : { pdi: 0, level: 0 as const, reason: null };
    return {
      footprint: v.footprint_cm,
      center: v.center_cm,
      headingDeg: v.heading_deg,
      cellIndex: v.cell_index,
      row: v.row,
      col: v.col,
      bboxNorm: v.bbox_norm,
      reliable: v.reliable,
      metrics,
      ...pdi,
    };
  });
}

/**
 * Cả hàng (≥ 3 xe) cùng lệch 1 hướng với độ phân tán nhỏ → nhiều khả năng lưới cấu hình sai hoặc
 * camera bị xoay, không phải mọi người cùng đậu sai. Trả lời mô tả để tạm dừng trừ điểm.
 */
export function detectRowMisalignment(
  analysis: AiAnalysis,
  detections: Detection[],
  rules: MonitorRules,
): string | null {
  for (const row of analysis.rows) {
    if (row.count < CONSENSUS_MIN_VEHICLES || row.median_dev_deg === null)
      continue;
    const median = row.median_dev_deg;
    if (Math.abs(median) <= rules.angleToleranceDeg) continue;
    if ((row.mad_deg ?? 0) > rules.angleToleranceDeg / 2) continue;
    const inRow = detections.filter(
      (d) => d.row === row.row && d.reliable && d.metrics,
    );
    const sameSide = inRow.filter(
      (d) =>
        Math.sign(d.metrics!.signedDev) === Math.sign(median) &&
        d.metrics!.dTheta > rules.angleToleranceDeg,
    );
    if (inRow.length && sameSide.length / inRow.length >= CONSENSUS_SHARE) {
      return `Cả hàng ${row.row + 1} lệch cùng hướng khoảng ${Math.round(Math.abs(median))}° - kiểm tra lại camera hoặc lưới ô`;
    }
  }
  return null;
}

@Injectable()
export class ZoneMonitorService {
  private readonly logger = new Logger(ZoneMonitorService.name);
  private readonly running = new Map<string, Promise<ZoneSnapshotDto | null>>();
  private readonly lastMotion = new Map<string, number>();
  private readonly lowLight = new Map<string, boolean>();

  constructor(
    private readonly camera: SurveillanceCameraClient,
    private readonly ai: ParkingAiClient,
    private readonly config: ParkingConfigRepository,
    private readonly state: MonitorStateRepository,
    private readonly lifecycle: ViolationLifecycleService,
    private readonly gateway: ParkingMonitorGateway,
  ) {}

  // #region Lịch chạy
  isRunning(zoneId: string): boolean {
    return this.running.has(zoneId);
  }

  markMotion(zoneId: string): void {
    this.lastMotion.set(zoneId, Date.now());
  }

  /** Nhịp chụp thích ứng: có xe đang bị cảnh báo → dày; vừa có chuyển động → thường; yên → thưa. */
  nextDelayMs(zone: MonitorZone, snapshot: ZoneSnapshotDto | null): number {
    const rules = resolveRules(zone.area, zone);
    const vehicles = snapshot?.vehicles ?? [];
    if (
      vehicles.some((v) => v.violationId && v.state === TrackState.CONFIRMED)
    ) {
      return rules.fastIntervalSeconds * 1000;
    }
    const busy = vehicles.some(
      (v) =>
        v.state === TrackState.ARRIVING || v.state === TrackState.SUSPECTED,
    );
    const recentMotion =
      Date.now() - (this.lastMotion.get(zone.id) ?? 0) < MOTION_RECENT_MS;
    if (busy || recentMotion || !snapshot)
      return rules.sampleIntervalSeconds * 1000;
    return rules.idleIntervalSeconds * 1000;
  }

  /** Mỗi vùng chỉ 1 lượt phân tích tại 1 thời điểm; lượt thủ công chờ lượt đang chạy xong rồi chạy mới. */
  async run(
    zone: MonitorZone,
    reason: RunReason,
  ): Promise<ZoneSnapshotDto | null> {
    const inflight = this.running.get(zone.id);
    if (inflight) {
      if (reason === 'schedule' || reason === 'motion') return inflight;
      await inflight.catch(() => null);
    }
    const job = this.execute(zone, reason).finally(() =>
      this.running.delete(zone.id),
    );
    this.running.set(zone.id, job);
    return job;
  }

  /**
   * Ảnh minh hoạ (overlay + nhìn từ trên, khoảng 60 KB) chỉ cần khi có người đang mở màn giám sát,
   * khi bấm tay, hoặc khi có xe đang nghi vi phạm để làm minh chứng. AI service chạy sau ngrok trên
   * mạng chậm nên lượt bình thường bỏ ảnh đi, kết quả chỉ còn vài trăm byte.
   */
  private needsOverlay(reason: RunReason, previous: Track[]): boolean {
    if (reason === 'manual' || reason === 'recheck') return true;
    if (this.gateway.hasViewers()) return true;
    return previous.some(
      (t) =>
        t.violationId ||
        t.state === TrackState.SUSPECTED ||
        t.state === TrackState.CONFIRMED,
    );
  }
  // #endregion

  // #region Chạy một lượt phân tích
  private async execute(
    zone: MonitorZone,
    reason: RunReason,
  ): Promise<ZoneSnapshotDto | null> {
    if (!zone.imageQuad) return null;
    const now = Date.now();
    const rules = resolveRules(zone.area, zone);
    const cells = buildCells(zone.lengthCm, zone.depthCm, zone.grid);
    const alerts: ZoneAlertDto[] = [];

    const captureUrl = zone.camera?.ipCamera;
    if (!captureUrl) {
      return this.saveOffline(zone, 'Camera chưa có URL chụp ảnh');
    }
    const lowLight = this.lowLight.get(zone.id) ?? false;
    let image: Buffer;
    try {
      image = await this.camera.capture(captureUrl, 'svga', lowLight);
    } catch {
      return this.saveOffline(
        zone,
        `Không chụp được ảnh từ ${zone.camera?.cameraCode ?? 'camera'}`,
      );
    }

    const reference =
      zone.detector === DetectorMode.YOLO
        ? null
        : await this.config.findReferenceImage(zone.id);
    const previous = await this.state.getTracks(zone.id);
    let analysis: AiAnalysis;
    try {
      analysis = await this.ai.analyze(
        image,
        toAiZoneConfig(
          zone,
          cells,
          rules,
          this.needsOverlay(reason, previous.tracks),
        ),
        reference,
      );
    } catch {
      return this.saveAlertOnly(zone, {
        type: 'AI_ERROR',
        message: 'AI service không phản hồi',
      });
    }
    if (!analysis.success && analysis.message) {
      alerts.push({ type: 'AI_ERROR', message: analysis.message });
    }
    this.lowLight.set(zone.id, analysis.brightness < LOW_LIGHT_BRIGHTNESS);

    const detections = toDetections(analysis, rules);
    const paused = await this.updatePause(
      zone,
      image,
      analysis,
      detections,
      rules,
      now,
    );
    if (paused) alerts.push({ type: paused.reason, message: paused.message });

    await this.lifecycle.syncTracks(previous.tracks);
    const { state: next, events } = updateTracks(
      previous,
      detections,
      now,
      rules,
      {
        vehicleLengthCm: zone.vehicleLengthCm,
        cellWidthCm: zone.lengthCm / zone.grid.cols,
        paused: paused !== null,
      },
    );
    // Hiếm: xác nhận vi phạm ngay lần đầu thấy lệch (m = 1) khi lượt này chưa xin ảnh -> vẽ bù minh chứng
    const needsEvidence = events.some(
      (e) => e.type === 'CONFIRMED' || e.type === 'COMPLIANT',
    );
    if (needsEvidence && !analysis.overlay_image) {
      const rendered = await this.ai
        .analyze(image, toAiZoneConfig(zone, cells, rules, true), reference)
        .catch(() => null);
      if (rendered) {
        analysis.overlay_image = rendered.overlay_image;
        analysis.birdseye_image = rendered.birdseye_image;
      }
    }
    const ctx = {
      zone,
      rules,
      cells,
      tracks: next.tracks,
      analysis,
      captured: image,
      lowLight: this.lowLight.get(zone.id) ?? false,
      now,
    };
    for (const event of events) {
      await this.lifecycle.handle(event, ctx);
    }
    await this.lifecycle.finalizeDue(ctx);
    const statuses = await this.lifecycle.syncTracks(next.tracks);
    await this.state.setTracks(zone.id, next);

    const snapshot = this.buildSnapshot(
      zone,
      cells,
      next.tracks,
      statuses,
      analysis,
      alerts,
      true,
      now,
    );
    await this.state.setSnapshot(zone.id, snapshot);
    this.gateway.emitSnapshot(snapshot);
    return snapshot;
  }
  // #endregion

  // #region Tạm dừng vùng
  /** Kiểm tra camera xê dịch định kỳ (ORB với ảnh lúc hiệu chỉnh) + "cả hàng cùng lệch". */
  private async updatePause(
    zone: MonitorZone,
    image: Buffer,
    analysis: AiAnalysis,
    detections: Detection[],
    rules: MonitorRules,
    now: number,
  ) {
    let pause = await this.state.getPause(zone.id);

    const lastDrift = await this.state.getDriftCheckedAt(zone.id);
    if (
      now - lastDrift >= rules.driftCheckMinutes * 60000 &&
      zone.referenceCapturedAt
    ) {
      await this.state.setDriftCheckedAt(zone.id, now);
      const reference = await this.config.findReferenceImage(zone.id);
      const drift =
        reference && zone.imageQuad
          ? await this.ai
              .drift(image, reference, zone.imageQuad)
              .catch(() => null)
          : null;
      if (drift?.ok && drift.shift_px !== null) {
        if (drift.shift_px > rules.driftShiftPx) {
          await this.config.updateZoneDrift(
            zone.id,
            drift.shift_px,
            drift.suggested_quad,
          );
          if (pause?.reason !== 'DRIFT') {
            pause = {
              reason: 'DRIFT',
              message: `Camera bị xê dịch khoảng ${Math.round(drift.shift_px)} px - đã tạm dừng trừ điểm, cần hiệu chỉnh lại`,
              since: new Date(now).toISOString(),
            };
            await this.state.setPause(zone.id, pause);
            this.gateway.emitAlert(zone.id, zone.name, {
              type: 'DRIFT',
              message: pause.message,
            });
          }
        } else {
          await this.config.updateZoneDrift(zone.id, drift.shift_px, null);
          if (pause?.reason === 'DRIFT') {
            pause = null;
            await this.state.setPause(zone.id, null);
          }
        }
      }
    }

    if (pause?.reason === 'DRIFT') return pause;
    const misaligned = detectRowMisalignment(analysis, detections, rules);
    if (misaligned && !pause) {
      pause = {
        reason: 'MISALIGNED',
        message: misaligned,
        since: new Date(now).toISOString(),
      };
      await this.state.setPause(zone.id, pause);
      this.gateway.emitAlert(zone.id, zone.name, {
        type: 'MISALIGNED',
        message: misaligned,
      });
    } else if (!misaligned && pause?.reason === 'MISALIGNED') {
      pause = null;
      await this.state.setPause(zone.id, null);
    }
    return pause;
  }
  // #endregion

  // #region Tạo snapshot
  private buildSnapshot(
    zone: MonitorZone,
    cells: GridCell[],
    tracks: Track[],
    statuses: Map<string, ParkingViolationStatus>,
    analysis: AiAnalysis | null,
    alerts: ZoneAlertDto[],
    cameraOnline: boolean,
    now: number,
  ): ZoneSnapshotDto {
    const visible = tracks.filter((t) => t.missed === 0 || t.violationId);
    const cellStates: SnapshotCellDto[] = cells.map((cell) => {
      const inCell = visible.filter((t) => t.cellIndex === cell.index);
      let state = cell.disabled ? CellState.DISABLED : CellState.EMPTY;
      let dTheta: number | null = null;
      let violationId: string | null = null;
      for (const track of inCell) {
        const last = track.samples.at(-1);
        dTheta = last?.dTheta ?? null;
        const status = track.violationId
          ? statuses.get(track.violationId)
          : undefined;
        if (track.violationId) violationId = track.violationId;
        if (status === ParkingViolationStatus.PENALIZED)
          state = CellState.PENALIZED;
        else if (status === ParkingViolationStatus.WARNED)
          state = CellState.WARNED;
        else if (
          status === ParkingViolationStatus.PENDING_REVIEW ||
          status === ParkingViolationStatus.UNIDENTIFIED
        ) {
          state = CellState.PENDING_REVIEW;
        } else if (
          track.state === TrackState.ARRIVING ||
          track.state === TrackState.SUSPECTED
        ) {
          state = CellState.TRACKING;
        } else if (state === CellState.EMPTY || state === CellState.DISABLED) {
          state = CellState.OK;
        }
      }
      return {
        index: cell.index,
        row: cell.row,
        col: cell.col,
        state,
        dTheta,
        violationId,
      };
    });

    // Ô trống nhưng bị xe bên cạnh lấn quá 30% thì thực tế không đậu được nữa
    let lostCells = 0;
    let freeCells = 0;
    for (const cell of cells) {
      if (cell.disabled) continue;
      const cs = cellStates[cell.index];
      if (cs.state !== CellState.EMPTY) continue;
      const area = polygonArea(cell.polygon);
      const intruded = visible.some(
        (t) => intersectionArea(t.footprint, cell.polygon) / area > 0.3,
      );
      if (intruded) lostCells += 1;
      else freeCells += 1;
    }

    const vehicles: SnapshotVehicleDto[] = visible.map((t) => {
      const last = t.samples.at(-1);
      return {
        trackId: t.id,
        cellIndex: t.cellIndex,
        state: t.state,
        footprint: t.footprint,
        headingDeg: t.headingDeg,
        dTheta: last?.dTheta ?? null,
        pdi: Math.round((last?.pdi ?? 0) * 100) / 100,
        level: last?.level ?? 0,
        reliable: last?.reliable ?? false,
        stationarySeconds: Math.round((now - t.stationarySince) / 1000),
        violationId: t.violationId,
      };
    });

    return {
      zoneId: zone.id,
      zoneCode: zone.code,
      zoneName: zone.name,
      areaId: zone.areaId,
      areaName: zone.area?.name ?? '',
      analyzedAt: new Date(now).toISOString(),
      detector: analysis?.detector_used ?? 'none',
      brightness: analysis?.brightness ?? 0,
      processingMs: analysis?.processing_time_ms ?? 0,
      cameraOnline,
      paused: alerts.some((a) => a.type === 'DRIFT' || a.type === 'MISALIGNED'),
      lengthCm: zone.lengthCm,
      depthCm: zone.depthCm,
      rows: zone.grid.rows,
      cols: zone.grid.cols,
      cells: cellStates,
      vehicles,
      alerts,
      freeCells,
      lostCells,
      overlayImage: analysis?.overlay_image ?? null,
      birdseyeImage: analysis?.birdseye_image ?? null,
    };
  }
  // #endregion

  // #region Lưu khi lỗi
  // Camera/AI lỗi: giữ nguyên ma trận lần trước (để màn hình không trống), chỉ gắn cảnh báo
  private async saveAlertOnly(
    zone: MonitorZone,
    alert: ZoneAlertDto,
    cameraOnline = true,
  ): Promise<ZoneSnapshotDto> {
    const previous = await this.state.getSnapshot(zone.id);
    const cells = buildCells(zone.lengthCm, zone.depthCm, zone.grid);
    const base =
      previous ??
      this.buildSnapshot(
        zone,
        cells,
        [],
        new Map(),
        null,
        [],
        cameraOnline,
        Date.now(),
      );
    const snapshot: ZoneSnapshotDto = {
      ...base,
      cameraOnline,
      alerts: [alert],
      analyzedAt: new Date().toISOString(),
    };
    await this.state.setSnapshot(zone.id, snapshot);
    this.gateway.emitSnapshot(snapshot);
    if (!previous?.alerts.some((a) => a.type === alert.type)) {
      this.gateway.emitAlert(zone.id, zone.name, alert);
      this.logger.warn(`Vùng ${zone.code}: ${alert.message}`);
    }
    return snapshot;
  }

  private saveOffline(
    zone: MonitorZone,
    message: string,
  ): Promise<ZoneSnapshotDto> {
    return this.saveAlertOnly(zone, { type: 'CAMERA_OFFLINE', message }, false);
  }
  // #endregion
}
