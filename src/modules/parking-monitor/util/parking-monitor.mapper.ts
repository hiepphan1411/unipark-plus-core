import {
  DIEM_ANH_HUONG,
  VIOLATION_LEVEL_TO_EVENT,
} from '../../reputation/util/reputation.constants';
import type { MonitorZone } from '../data-access/monitor-zone.entity';
import type { ParkingArea } from '../data-access/parking-area.entity';
import type { ParkingViolation } from '../data-access/parking-violation.entity';
import type {
  MonitorZoneResponseDto,
  ParkingAreaResponseDto,
} from '../dto/parking-config.dto';
import type {
  ParkingViolationDetailDto,
  ParkingViolationDto,
} from '../dto/parking-violation.dto';
import {
  buildCells,
  cellLabel,
  DEFAULT_GRID,
  type ZoneGrid,
} from './grid.util';
import {
  DEFAULT_MONITOR_RULES,
  type MonitorRules,
  VIOLATION_REASON_LABEL,
  ViolationReason,
} from './parking-monitor.constants';

function definedOnly<T extends object>(
  value: Partial<T> | null | undefined,
): Partial<T> {
  if (!value) return {};
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined && v !== null),
  ) as Partial<T>;
}

/** Ngưỡng hiệu lực: mặc định hệ thống ⊕ nhà xe ⊕ vùng (cấp sau ghi đè cấp trước). */
export function resolveRules(
  area: Pick<ParkingArea, 'defaultRules'> | null | undefined,
  zone: Pick<MonitorZone, 'rules'> | null | undefined,
): MonitorRules {
  const rules = {
    ...DEFAULT_MONITOR_RULES,
    ...definedOnly(area?.defaultRules),
    ...definedOnly(zone?.rules),
  };
  // m không được lớn hơn n, nếu không sẽ không bao giờ xác nhận được vi phạm
  rules.confirmM = Math.min(rules.confirmM, rules.confirmN);
  rules.pdiLevel3 = Math.max(rules.pdiLevel3, rules.pdiLevel2);
  return rules;
}

export function normalizeGrid(
  grid: Partial<ZoneGrid> | null | undefined,
): ZoneGrid {
  const rows = grid?.rows ?? DEFAULT_GRID.rows;
  const cols = grid?.cols ?? DEFAULT_GRID.cols;
  return {
    rows,
    cols,
    rowGapCm: grid?.rowGapCm ?? 0,
    rowHeadingsDeg: Array.from(
      { length: rows },
      (_, r) => grid?.rowHeadingsDeg?.[r] ?? 90,
    ),
    disabledCells: (grid?.disabledCells ?? []).filter(
      (i) => Number.isInteger(i) && i >= 0 && i < rows * cols,
    ),
  };
}

export function levelPoints(level: number | null): number | null {
  if (level === null || level < 1 || level > 3) return null;
  return DIEM_ANH_HUONG[VIOLATION_LEVEL_TO_EVENT[level as 1 | 2 | 3]];
}

export function toAreaDto(
  area: ParkingArea,
  zoneCount: number,
): ParkingAreaResponseDto {
  return {
    id: area.id,
    code: area.code,
    name: area.name,
    description: area.description,
    defaultRules: area.defaultRules,
    isActive: area.isActive,
    zoneCount,
    createdAt: area.createdAt,
  };
}

export function toZoneDto(zone: MonitorZone): MonitorZoneResponseDto {
  return {
    id: zone.id,
    areaId: zone.areaId,
    areaName: zone.area?.name ?? '',
    code: zone.code,
    name: zone.name,
    cameraId: zone.cameraId,
    cameraCode: zone.camera?.cameraCode ?? null,
    imageQuad: zone.imageQuad,
    lengthCm: zone.lengthCm,
    depthCm: zone.depthCm,
    grid: zone.grid,
    cells: buildCells(zone.lengthCm, zone.depthCm, zone.grid),
    vehicleLengthCm: zone.vehicleLengthCm,
    vehicleWidthCm: zone.vehicleWidthCm,
    cameraFootCm: zone.cameraFootCm,
    detector: zone.detector,
    angleGain: zone.angleGain,
    rules: zone.rules,
    effectiveRules: resolveRules(zone.area, zone),
    hasReferenceImage: zone.referenceCapturedAt !== null,
    referenceCapturedAt: zone.referenceCapturedAt,
    calibratedAt: zone.calibratedAt,
    driftShiftPx: zone.driftShiftPx,
    hasDriftSuggestion: zone.driftSuggestedQuad !== null,
    isActive: zone.isActive,
  };
}

/** "đậu lệch góc 27°" - dùng chung cho thông báo, ghi chú sổ uy tín và màn hình. */
export function violationSummary(v: ParkingViolation): string | null {
  if (!v.reason) return null;
  const label = VIOLATION_REASON_LABEL[v.reason];
  const detected = v.metrics?.detected;
  if (v.reason === ViolationReason.ANGLE && detected) {
    return `${label} ${Math.round(detected.dTheta)}°`;
  }
  return label;
}

export function toViolationDto(v: ParkingViolation): ParkingViolationDto {
  return {
    id: v.id,
    status: v.status,
    reason: v.reason,
    summary: violationSummary(v),
    level: v.level,
    zoneId: v.zoneId,
    zoneName: v.zone?.name ?? '',
    areaName: v.zone?.area?.name ?? '',
    gridRow: v.gridRow,
    gridCol: v.gridCol,
    cellLabel:
      v.gridRow !== null && v.gridCol !== null
        ? cellLabel(v.gridRow, v.gridCol)
        : null,
    plateText: v.plateText,
    userId: v.userId,
    userName: v.user?.fullName ?? null,
    identifyConfidence: v.identifyConfidence,
    forced: v.forcedByViolationId !== null,
    detected: v.metrics?.detected ?? null,
    finalPdi: v.metrics?.final?.pdi ?? null,
    points: levelPoints(v.level),
    detectedAt: v.detectedAt,
    deadlineAt: v.deadlineAt,
    resolvedAt: v.resolvedAt,
    reputationEventId: v.reputationEventId,
    note: v.note,
  };
}

export function toViolationDetailDto(
  v: ParkingViolation,
): ParkingViolationDetailDto {
  return {
    ...toViolationDto(v),
    evidenceImage: v.evidenceImage ?? null,
    evidenceBirdseye: v.evidenceBirdseye ?? null,
    finalImage: v.finalImage ?? null,
    plateImage: v.plateImage ?? null,
    candidates: v.identifyCandidates ?? [],
  };
}
