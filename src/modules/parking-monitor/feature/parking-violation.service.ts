import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { MonitorStateRepository } from '../data-access/monitor-state.repository';
import { ParkingConfigRepository } from '../data-access/parking-config.repository';
import { ParkingViolationRepository } from '../data-access/parking-violation.repository';
import type {
  ParkingStatsDto,
  ParkingViolationDetailDto,
  ParkingViolationDto,
  ParkingViolationListDto,
  RecheckResultDto,
  ReviewViolationDto,
  StatsQueryDto,
  ViolationQueryDto,
} from '../dto/parking-violation.dto';
import type { ZoneSnapshotDto } from '../dto/zone-snapshot.dto';
import {
  ParkingMonitorErrorMessage,
  ParkingViolationStatus,
  RECHECK_COOLDOWN_SECONDS,
} from '../util/parking-monitor.constants';
import {
  resolveRules,
  toViolationDetailDto,
  toViolationDto,
} from '../util/parking-monitor.mapper';
import { ViolationLifecycleService } from './violation-lifecycle.service';
import { ZoneMonitorService } from './zone-monitor.service';

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class ParkingViolationService {
  constructor(
    private readonly violations: ParkingViolationRepository,
    private readonly config: ParkingConfigRepository,
    private readonly state: MonitorStateRepository,
    private readonly monitor: ZoneMonitorService,
    private readonly lifecycle: ViolationLifecycleService,
  ) {}

  // ------------------------------------------------------------------ bảo vệ / admin

  async list(query: ViolationQueryDto): Promise<ParkingViolationListDto> {
    const [rows, total] = await this.violations.list({
      status: query.status,
      zoneId: query.zoneId,
      areaId: query.areaId,
      from: query.from,
      to: query.to,
      page: query.page,
      limit: query.limit,
    });
    return {
      items: rows.map(toViolationDto),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async detail(id: string): Promise<ParkingViolationDetailDto> {
    const v = await this.violations.findById(id, true);
    if (!v)
      throw new NotFoundException(
        ParkingMonitorErrorMessage.VIOLATION_NOT_FOUND,
      );
    return toViolationDetailDto(v);
  }

  async review(
    id: string,
    dto: ReviewViolationDto,
    actor: RequestUser,
  ): Promise<ParkingViolationDto> {
    const v = await this.lifecycle.review(id, dto, actor);
    return toViolationDto(v);
  }

  /** Ma trận ô của mọi vùng đang giám sát (không kèm ảnh để nhẹ). */
  async matrix(areaId?: string): Promise<ZoneSnapshotDto[]> {
    const zones = await this.config.findZones(areaId);
    const snapshots: ZoneSnapshotDto[] = [];
    for (const zone of zones.filter((z) => z.isActive)) {
      const s = await this.state.getSnapshot(zone.id);
      if (s) snapshots.push({ ...s, overlayImage: null, birdseyeImage: null });
    }
    return snapshots;
  }

  async zoneSnapshot(zoneId: string): Promise<ZoneSnapshotDto> {
    const snapshot = await this.state.getSnapshot(zoneId);
    if (!snapshot)
      throw new NotFoundException(ParkingMonitorErrorMessage.ZONE_NOT_FOUND);
    return snapshot;
  }

  async stats(query: StatsQueryDto): Promise<ParkingStatsDto> {
    const to = query.to ?? new Date();
    const from = query.from ?? new Date(to.getTime() - 7 * DAY_MS);
    const [byStatus, heat, zones] = await Promise.all([
      this.violations.statusCounts(from, to),
      this.violations.heatmap(from, to),
      this.config.findZones(),
    ]);
    const count = (s: ParkingViolationStatus) =>
      byStatus.find((r) => r.status === s)?.count ?? 0;
    const resolved = count(ParkingViolationStatus.RESOLVED_BY_USER);
    const penalized = count(ParkingViolationStatus.PENALIZED);
    const zoneName = new Map(zones.map((z) => [z.id, z.name]));
    return {
      from,
      to,
      total: byStatus.reduce((sum, r) => sum + r.count, 0),
      selfResolvedRate:
        resolved + penalized ? resolved / (resolved + penalized) : 0,
      byStatus,
      heatmap: heat.map((h) => ({
        ...h,
        zoneName: zoneName.get(h.zoneId) ?? '',
      })),
    };
  }

  // ------------------------------------------------------------------ SV/GV

  async listMine(
    userId: number,
    page: number,
    limit: number,
  ): Promise<ParkingViolationListDto> {
    const [rows, total] = await this.violations.findMine(userId, page, limit);
    return { items: rows.map(toViolationDto), total, page, limit };
  }

  async listMineOpen(userId: number): Promise<ParkingViolationDto[]> {
    return (await this.violations.findMineOpen(userId)).map(toViolationDto);
  }

  async mineDetail(
    userId: number,
    id: string,
  ): Promise<ParkingViolationDetailDto> {
    const v = await this.violations.findById(id, true);
    if (!v || v.userId !== userId) {
      throw new NotFoundException(
        ParkingMonitorErrorMessage.VIOLATION_NOT_FOUND,
      );
    }
    // Người dùng không cần (và không nên thấy) danh sách xe/biển số của người khác
    return { ...toViolationDetailDto(v), candidates: [] };
  }

  /**
   * "Tôi đã chỉnh lại": chụp kiểm tra ngay vài lần liền nhau (đủ m mẫu đúng liên tiếp như luật
   * xác nhận) thay vì chờ nhịp chụp định kỳ - người dùng biết kết quả sau vài giây.
   */
  async recheck(userId: number, id: string): Promise<RecheckResultDto> {
    const v = await this.violations.findById(id);
    if (!v || v.userId !== userId) {
      throw new NotFoundException(
        ParkingMonitorErrorMessage.VIOLATION_NOT_FOUND,
      );
    }
    if (v.status !== ParkingViolationStatus.WARNED) {
      throw new ConflictException(
        ParkingMonitorErrorMessage.VIOLATION_NOT_OPEN,
      );
    }
    if (!(await this.state.acquireRecheck(id, RECHECK_COOLDOWN_SECONDS))) {
      throw new HttpException(
        ParkingMonitorErrorMessage.RECHECK_TOO_SOON,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const zone = await this.config.findZone(v.zoneId);
    if (!zone)
      throw new NotFoundException(ParkingMonitorErrorMessage.ZONE_NOT_FOUND);
    const rules = resolveRules(zone.area, zone);

    let currentDTheta: number | null = null;
    let aligned = false;
    for (let attempt = 0; attempt < rules.confirmM; attempt++) {
      const snapshot = await this.monitor.run(zone, 'recheck');
      const vehicle = snapshot?.vehicles.find((x) => x.violationId === id);
      const latest = await this.violations.findById(id);
      if (latest && latest.status !== ParkingViolationStatus.WARNED) break;
      if (!vehicle) break;
      currentDTheta = vehicle.dTheta;
      aligned = vehicle.reliable && vehicle.level === 0;
      if (!aligned) break;
    }

    const updated = (await this.violations.findById(id)) ?? v;
    const resolved = updated.status === ParkingViolationStatus.RESOLVED_BY_USER;
    return {
      violation: toViolationDto(updated),
      aligned: resolved || aligned,
      currentDTheta,
      message: resolved
        ? 'Xe đã đúng vị trí. Bạn không bị trừ điểm uy tín.'
        : aligned
          ? 'Xe gần như đã đúng, hệ thống đang xác nhận thêm vài giây.'
          : currentDTheta !== null
            ? `Xe vẫn còn lệch khoảng ${Math.round(currentDTheta)}°.`
            : 'Chưa thấy rõ xe trong khung hình, thử lại sau ít giây.',
    };
  }
}
