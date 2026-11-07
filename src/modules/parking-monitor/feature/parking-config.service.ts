import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { CameraType } from '../../vehicle-checkin/util/vehicle-checkin.constants';
import { MonitorStateRepository } from '../data-access/monitor-state.repository';
import { MonitorZone } from '../data-access/monitor-zone.entity';
import { ParkingArea } from '../data-access/parking-area.entity';
import { ParkingConfigRepository } from '../data-access/parking-config.repository';
import type {
  CalibrateZoneDto,
  CalibrationPreviewDto,
  CreateMonitorZoneDto,
  CreateParkingAreaDto,
  MonitorZoneResponseDto,
  ParkingAreaResponseDto,
  UpdateMonitorZoneDto,
  UpdateParkingAreaDto,
} from '../dto/parking-config.dto';
import type { ZoneSnapshotDto } from '../dto/zone-snapshot.dto';
import type { Vec2 } from '../util/geometry.util';
import { buildCells, isValidGrid, type ZoneGrid } from '../util/grid.util';
import {
  DEFAULT_VEHICLE_LENGTH_CM,
  DEFAULT_VEHICLE_WIDTH_CM,
  DetectorMode,
  ParkingMonitorErrorMessage,
} from '../util/parking-monitor.constants';
import {
  normalizeGrid,
  resolveRules,
  toAreaDto,
  toZoneDto,
} from '../util/parking-monitor.mapper';
import { ParkingMonitorScheduler } from './parking-monitor.scheduler';
import {
  type AiZoneConfig,
  bufferToDataUri,
  ParkingAiClient,
  SurveillanceCameraClient,
} from './surveillance-clients.service';
import {
  toAiCells,
  toAiZoneConfig,
  ZoneMonitorService,
} from './zone-monitor.service';

function validQuad(quad: unknown): quad is Vec2[] {
  return (
    Array.isArray(quad) &&
    quad.length === 4 &&
    quad.every(
      (p) =>
        Array.isArray(p) &&
        p.length === 2 &&
        p.every((v) => typeof v === 'number' && v >= -0.5 && v <= 1.5),
    )
  );
}

@Injectable()
export class ParkingConfigService {
  constructor(
    private readonly repository: ParkingConfigRepository,
    private readonly state: MonitorStateRepository,
    private readonly camera: SurveillanceCameraClient,
    private readonly ai: ParkingAiClient,
    private readonly monitor: ZoneMonitorService,
    private readonly scheduler: ParkingMonitorScheduler,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  // ------------------------------------------------------------------ nhà xe

  async listAreas(): Promise<ParkingAreaResponseDto[]> {
    const [areas, counts] = await Promise.all([
      this.repository.findAreas(),
      this.repository.zoneCountsByArea(),
    ]);
    return areas.map((a) => toAreaDto(a, counts.get(a.id) ?? 0));
  }

  async createArea(dto: CreateParkingAreaDto): Promise<ParkingAreaResponseDto> {
    const code = dto.code.trim().toUpperCase();
    if (await this.repository.areaCodeTaken(code)) {
      throw new ConflictException(ParkingMonitorErrorMessage.AREA_CODE_TAKEN);
    }
    const area = Object.assign(new ParkingArea(), {
      code,
      name: dto.name.trim(),
      description: dto.description?.trim() || null,
      defaultRules: dto.defaultRules ? { ...dto.defaultRules } : null,
      isActive: dto.isActive ?? true,
    });
    return toAreaDto(await this.repository.saveArea(area), 0);
  }

  async updateArea(
    id: string,
    dto: UpdateParkingAreaDto,
  ): Promise<ParkingAreaResponseDto> {
    const area = await this.requireArea(id);
    if (dto.code !== undefined) {
      const code = dto.code.trim().toUpperCase();
      if (
        code !== area.code &&
        (await this.repository.areaCodeTaken(code, id))
      ) {
        throw new ConflictException(ParkingMonitorErrorMessage.AREA_CODE_TAKEN);
      }
      area.code = code;
    }
    if (dto.name !== undefined) area.name = dto.name.trim();
    if (dto.description !== undefined)
      area.description = dto.description.trim() || null;
    if (dto.defaultRules !== undefined)
      area.defaultRules = { ...dto.defaultRules };
    if (dto.isActive !== undefined) area.isActive = dto.isActive;
    const saved = await this.repository.saveArea(area);
    this.scheduler.invalidate();
    return toAreaDto(saved, await this.repository.countZonesOfArea(id));
  }

  async removeArea(id: string): Promise<{ status: string }> {
    const area = await this.requireArea(id);
    if (await this.repository.countZonesOfArea(id)) {
      throw new ConflictException(ParkingMonitorErrorMessage.AREA_HAS_ZONES);
    }
    await this.repository.removeArea(area);
    return { status: 'deleted' };
  }

  // ------------------------------------------------------------------ vùng giám sát

  async listZones(areaId?: string): Promise<MonitorZoneResponseDto[]> {
    return (await this.repository.findZones(areaId)).map(toZoneDto);
  }

  async getZone(id: string): Promise<MonitorZoneResponseDto> {
    return toZoneDto(await this.requireZone(id));
  }

  async createZone(dto: CreateMonitorZoneDto): Promise<MonitorZoneResponseDto> {
    await this.requireArea(dto.areaId);
    const code = dto.code.trim().toUpperCase();
    if (await this.repository.zoneCodeTaken(dto.areaId, code)) {
      throw new ConflictException(ParkingMonitorErrorMessage.ZONE_CODE_TAKEN);
    }
    if (dto.cameraId) await this.assertCameraUsable(dto.cameraId);
    const zone = Object.assign(new MonitorZone(), {
      areaId: dto.areaId,
      code,
      name: dto.name.trim(),
      cameraId: dto.cameraId ?? null,
      imageQuad: null,
      lengthCm: dto.lengthCm ?? 600,
      depthCm: dto.depthCm ?? 200,
      grid: normalizeGrid(dto.grid as Partial<ZoneGrid> | undefined),
      vehicleLengthCm: dto.vehicleLengthCm ?? DEFAULT_VEHICLE_LENGTH_CM,
      vehicleWidthCm: dto.vehicleWidthCm ?? DEFAULT_VEHICLE_WIDTH_CM,
      cameraFootCm: dto.cameraFootCm ?? null,
      detector: dto.detector ?? DetectorMode.AUTO,
      angleGain: dto.angleGain ?? 1,
      rules: dto.rules ? { ...dto.rules } : null,
      referenceCapturedAt: null,
      calibratedAt: null,
      driftSuggestedQuad: null,
      driftShiftPx: null,
      isActive: dto.isActive ?? true,
    });
    this.assertGrid(zone);
    const saved = await this.repository.saveZone(zone);
    this.scheduler.invalidate(saved.id);
    return this.getZone(saved.id);
  }

  async updateZone(
    id: string,
    dto: UpdateMonitorZoneDto,
  ): Promise<MonitorZoneResponseDto> {
    const zone = await this.requireZone(id);
    if (dto.areaId !== undefined && dto.areaId !== zone.areaId) {
      await this.requireArea(dto.areaId);
      zone.areaId = dto.areaId;
    }
    if (dto.code !== undefined) {
      const code = dto.code.trim().toUpperCase();
      if (
        code !== zone.code &&
        (await this.repository.zoneCodeTaken(zone.areaId, code, id))
      ) {
        throw new ConflictException(ParkingMonitorErrorMessage.ZONE_CODE_TAKEN);
      }
      zone.code = code;
    }
    if (dto.name !== undefined) zone.name = dto.name.trim();
    if (dto.cameraId !== undefined && dto.cameraId !== zone.cameraId) {
      await this.assertCameraUsable(dto.cameraId, id);
      zone.cameraId = dto.cameraId;
      zone.camera = undefined;
    }
    // Đổi hình học/lưới thì các xe đang theo dõi không còn khớp ô cũ - xoá trạng thái theo dõi
    let geometryChanged = false;
    if (dto.lengthCm !== undefined) {
      geometryChanged ||= dto.lengthCm !== zone.lengthCm;
      zone.lengthCm = dto.lengthCm;
    }
    if (dto.depthCm !== undefined) {
      geometryChanged ||= dto.depthCm !== zone.depthCm;
      zone.depthCm = dto.depthCm;
    }
    if (dto.grid !== undefined) {
      zone.grid = normalizeGrid({
        ...zone.grid,
        ...(dto.grid as Partial<ZoneGrid>),
      });
      geometryChanged = true;
    }
    if (dto.vehicleLengthCm !== undefined)
      zone.vehicleLengthCm = dto.vehicleLengthCm;
    if (dto.vehicleWidthCm !== undefined)
      zone.vehicleWidthCm = dto.vehicleWidthCm;
    if (dto.cameraFootCm !== undefined) zone.cameraFootCm = dto.cameraFootCm;
    if (dto.detector !== undefined) zone.detector = dto.detector;
    if (dto.angleGain !== undefined) zone.angleGain = dto.angleGain;
    if (dto.rules !== undefined) zone.rules = { ...dto.rules };
    if (dto.isActive !== undefined) zone.isActive = dto.isActive;
    this.assertGrid(zone);
    await this.repository.saveZone(zone);
    if (geometryChanged) await this.state.clearTracks(id);
    this.scheduler.invalidate(id);
    return this.getZone(id);
  }

  async removeZone(id: string): Promise<{ status: string }> {
    const zone = await this.requireZone(id);
    const [{ count }] = await this.dataSource.query<{ count: number }[]>(
      `SELECT COUNT(*)::int AS count FROM parking_violations WHERE zone_id = $1`,
      [id],
    );
    if (count > 0)
      throw new ConflictException(
        ParkingMonitorErrorMessage.ZONE_HAS_VIOLATIONS,
      );
    await this.repository.removeZone(zone);
    await this.state.clearTracks(id);
    await this.state.setPause(id, null);
    this.scheduler.invalidate();
    return { status: 'deleted' };
  }

  // ------------------------------------------------------------------ hiệu chỉnh

  /** Chụp ảnh hiện tại và vẽ thử khung + lưới theo cấu hình đang chỉnh (chưa lưu nếu save=false). */
  async calibrate(
    id: string,
    dto: CalibrateZoneDto,
    save: boolean,
  ): Promise<CalibrationPreviewDto> {
    const zone = await this.requireZone(id);
    if (!validQuad(dto.imageQuad)) {
      throw new BadRequestException(ParkingMonitorErrorMessage.QUAD_INVALID);
    }
    const grid = normalizeGrid(dto.grid);
    if (!isValidGrid(grid, dto.lengthCm, dto.depthCm)) {
      throw new BadRequestException(ParkingMonitorErrorMessage.GRID_INVALID);
    }
    const image = await this.captureOf(zone);
    const cells = buildCells(dto.lengthCm, dto.depthCm, grid);
    const result = await this.ai.calibrate(image, {
      image_quad: dto.imageQuad,
      length_cm: dto.lengthCm,
      depth_cm: dto.depthCm,
      cells: toAiCells(cells),
      check_segments: (dto.checkSegments ?? []).map((s) => ({
        a: s.a,
        b: s.b,
        distance_cm: s.distanceCm,
      })),
    });

    if (save) {
      zone.imageQuad = dto.imageQuad;
      zone.lengthCm = dto.lengthCm;
      zone.depthCm = dto.depthCm;
      zone.grid = grid;
      zone.calibratedAt = new Date();
      zone.driftSuggestedQuad = null;
      zone.driftShiftPx = null;
      await this.repository.saveZone(zone);
      await this.state.clearTracks(id);
      await this.state.setPause(id, null);
      await this.state.setDriftCheckedAt(id, 0);
      this.scheduler.invalidate(id);
    }
    return {
      overlayImage: result.overlay_image,
      birdseyeImage: result.birdseye_image,
      checks: result.checks.map((c) => ({
        distanceCm: c.distance_cm,
        measuredCm: c.measured_cm,
        errorCm: c.error_cm,
      })),
      maxErrorCm: result.max_error_cm,
      homography: result.homography,
    };
  }

  /** Chụp ảnh nền lúc vùng trống: dùng cho cách trừ nền và làm mốc so camera xê dịch. */
  async captureReference(id: string): Promise<MonitorZoneResponseDto> {
    const zone = await this.requireZone(id);
    const image = await this.captureOf(zone);
    await this.repository.saveReferenceImage(id, bufferToDataUri(image));
    await this.repository.updateZoneDrift(id, null, null);
    await this.state.setPause(id, null);
    await this.state.setDriftCheckedAt(id, Date.now());
    this.scheduler.invalidate(id);
    return this.getZone(id);
  }

  async applyDriftSuggestion(id: string): Promise<MonitorZoneResponseDto> {
    const zone = await this.requireZone(id);
    if (!zone.driftSuggestedQuad) {
      throw new BadRequestException(
        ParkingMonitorErrorMessage.NO_DRIFT_SUGGESTION,
      );
    }
    zone.imageQuad = zone.driftSuggestedQuad;
    zone.driftSuggestedQuad = null;
    zone.driftShiftPx = null;
    zone.calibratedAt = new Date();
    await this.repository.saveZone(zone);
    await this.state.clearTracks(id);
    await this.state.setPause(id, null);
    this.scheduler.invalidate(id);
    return this.getZone(id);
  }

  async analyzeNow(id: string): Promise<ZoneSnapshotDto> {
    const zone = await this.requireZone(id);
    if (!zone.imageQuad) {
      throw new BadRequestException(
        ParkingMonitorErrorMessage.ZONE_NOT_CALIBRATED,
      );
    }
    const snapshot = await this.monitor.run(zone, 'manual');
    if (!snapshot)
      throw new ServiceUnavailableException(
        ParkingMonitorErrorMessage.CAMERA_UNREACHABLE,
      );
    return snapshot;
  }

  /** Cấu hình gửi AI - để chạy scripts/evaluate_parking.py trên bộ ảnh tự gán nhãn. */
  async exportConfig(id: string): Promise<AiZoneConfig> {
    const zone = await this.requireZone(id);
    if (!zone.imageQuad) {
      throw new BadRequestException(
        ParkingMonitorErrorMessage.ZONE_NOT_CALIBRATED,
      );
    }
    const rules = resolveRules(zone.area, zone);
    return toAiZoneConfig(
      zone,
      buildCells(zone.lengthCm, zone.depthCm, zone.grid),
      rules,
      false,
    );
  }

  // ------------------------------------------------------------------ tiện ích

  private async captureOf(zone: MonitorZone): Promise<Buffer> {
    if (!zone.camera?.ipCamera) {
      throw new BadRequestException(ParkingMonitorErrorMessage.CAMERA_NO_URL);
    }
    return this.camera.capture(zone.camera.ipCamera, 'svga');
  }

  private assertGrid(zone: MonitorZone): void {
    if (!isValidGrid(zone.grid, zone.lengthCm, zone.depthCm)) {
      throw new BadRequestException(ParkingMonitorErrorMessage.GRID_INVALID);
    }
  }

  private async assertCameraUsable(
    cameraId: string,
    exceptZoneId?: string,
  ): Promise<void> {
    const camera = await this.repository.findCamera(cameraId);
    if (!camera)
      throw new NotFoundException(ParkingMonitorErrorMessage.CAMERA_NOT_FOUND);
    if (camera.type !== CameraType.SURVEILLANCE) {
      throw new BadRequestException(
        ParkingMonitorErrorMessage.CAMERA_NOT_SURVEILLANCE,
      );
    }
    if (await this.repository.cameraTaken(cameraId, exceptZoneId)) {
      throw new ConflictException(ParkingMonitorErrorMessage.CAMERA_IN_USE);
    }
  }

  private async requireArea(id: string): Promise<ParkingArea> {
    const area = await this.repository.findArea(id);
    if (!area)
      throw new NotFoundException(ParkingMonitorErrorMessage.AREA_NOT_FOUND);
    return area;
  }

  private async requireZone(id: string): Promise<MonitorZone> {
    const zone = await this.repository.findZone(id);
    if (!zone)
      throw new NotFoundException(ParkingMonitorErrorMessage.ZONE_NOT_FOUND);
    return zone;
  }
}
