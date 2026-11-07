import {
  type Vec2,
  axialMean,
  axialSignedDiff,
  distance,
  iou,
} from './geometry.util';
import { solveAssignment } from './hungarian.util';
import {
  MonitorRules,
  TRACK_MAX_MISSED,
  TRACK_MAX_SAMPLES,
  TRACK_MOVE_DEG,
  TRACK_MOVE_RATIO,
  TrackState,
  ViolationReason,
} from './parking-monitor.constants';
import type { DeviationMetrics, ViolationLevel } from './pdi.util';

/** Một xe trong 1 lần chụp, đã có PDI theo ngưỡng của vùng. */
export interface Detection {
  footprint: Vec2[];
  center: Vec2;
  headingDeg: number;
  cellIndex: number | null;
  row: number | null;
  col: number | null;
  bboxNorm: [number, number, number, number];
  reliable: boolean;
  metrics: DeviationMetrics | null;
  pdi: number;
  level: ViolationLevel;
  reason: ViolationReason | null;
}

export interface TrackSample {
  t: number;
  headingDeg: number;
  dTheta: number;
  signedDev: number;
  pdi: number;
  level: ViolationLevel;
  reason: ViolationReason | null;
  reliable: boolean;
}

export interface Track {
  id: string;
  cellIndex: number | null;
  row: number | null;
  col: number | null;
  center: Vec2;
  footprint: Vec2[];
  headingDeg: number;
  bboxNorm: [number, number, number, number];
  firstSeenAt: number;
  lastSeenAt: number;
  stationarySince: number;
  missed: number;
  state: TrackState;
  samples: TrackSample[];
  violationId: string | null;
}

export interface ZoneTrackState {
  seq: number;
  tracks: Track[];
}

export type TrackEvent =
  | { type: 'CONFIRMED'; track: Track }
  | { type: 'COMPLIANT'; track: Track }
  | { type: 'GONE'; track: Track };

export interface TrackerOptions {
  vehicleLengthCm: number;
  cellWidthCm: number;
  // Đang nghi camera xê dịch / lưới sai: vẫn theo dõi nhưng không mở vi phạm mới
  paused: boolean;
}

export const EMPTY_TRACK_STATE: ZoneTrackState = { seq: 0, tracks: [] };

// Ghép không được nếu tổng chi phí vượt mức này (IoU gần 0 và tâm cách xa)
const MAX_MATCH_COST = 1.4;

function matchCost(track: Track, det: Detection, cellWidthCm: number): number {
  const overlap = iou(track.footprint, det.footprint);
  const dist = distance(track.center, det.center);
  if (overlap === 0 && dist > cellWidthCm * 0.75) {
    return Number.POSITIVE_INFINITY;
  }
  return 1 - overlap + 0.5 * Math.min(1, dist / cellWidthCm);
}

function toSample(det: Detection, now: number): TrackSample {
  return {
    t: now,
    headingDeg: det.headingDeg,
    dTheta: det.metrics?.dTheta ?? 0,
    signedDev: det.metrics?.signedDev ?? 0,
    pdi: det.pdi,
    level: det.level,
    reason: det.reason,
    reliable: det.reliable && det.metrics !== null,
  };
}

/** Các mẫu tin cậy gần nhất, chỉ tính từ lúc xe đứng yên. */
export function recentReliable(
  track: Track,
  count: number,
  since = track.stationarySince,
): TrackSample[] {
  return track.samples.filter((s) => s.reliable && s.t >= since).slice(-count);
}

function evaluate(
  track: Track,
  now: number,
  rules: MonitorRules,
  paused: boolean,
): TrackEvent | null {
  if (track.state === TrackState.CLOSED) return null;

  if (track.state === TrackState.CONFIRMED) {
    // Đang trong ân hạn: m mẫu liền nhau đều đúng → người dùng đã tự chỉnh
    const lastM = track.samples
      .filter((s) => s.reliable)
      .slice(-rules.confirmM);
    if (lastM.length === rules.confirmM && lastM.every((s) => s.level === 0)) {
      track.state = TrackState.PARKED_OK;
      return { type: 'COMPLIANT', track };
    }
    return null;
  }

  const settled = now - track.stationarySince >= rules.settleSeconds * 1000;
  if (!settled) {
    track.state = TrackState.ARRIVING;
    return null;
  }
  const recent = recentReliable(track, rules.confirmN);
  if (recent.length === 0) return null;
  const violating = recent.filter((s) => s.level > 0);
  const { resultant } = axialMean(recent.map((s) => s.headingDeg));
  if (
    !paused &&
    violating.length >= rules.confirmM &&
    resultant >= rules.minResultant
  ) {
    track.state = TrackState.CONFIRMED;
    return { type: 'CONFIRMED', track };
  }
  track.state =
    violating.length > 0 ? TrackState.SUSPECTED : TrackState.PARKED_OK;
  return null;
}

/**
 * Cập nhật các xe đang theo dõi bằng kết quả của 1 lần chụp.
 * Hàm thuần: không đọc/ghi DB, trả trạng thái mới + sự kiện để service xử lý.
 */
export function updateTracks(
  previous: ZoneTrackState,
  detections: readonly Detection[],
  now: number,
  rules: MonitorRules,
  options: TrackerOptions,
): { state: ZoneTrackState; events: TrackEvent[] } {
  const state: ZoneTrackState = structuredClone(previous);
  const events: TrackEvent[] = [];
  const cost = state.tracks.map((t) =>
    detections.map((d) => matchCost(t, d, options.cellWidthCm)),
  );
  const assignment = solveAssignment(cost, MAX_MATCH_COST);
  const matchedDetections = new Set<number>();
  const moveCm = TRACK_MOVE_RATIO * options.vehicleLengthCm;

  const kept: Track[] = [];
  state.tracks.forEach((track, i) => {
    const j = assignment[i];
    if (j < 0) {
      track.missed += 1;
      if (track.missed > TRACK_MAX_MISSED) {
        events.push({ type: 'GONE', track });
        return;
      }
      kept.push(track);
      return;
    }
    matchedDetections.add(j);
    const det = detections[j];
    const moved =
      distance(track.center, det.center) > moveCm ||
      Math.abs(axialSignedDiff(track.headingDeg, det.headingDeg)) >
        TRACK_MOVE_DEG;
    if (moved) track.stationarySince = now;
    Object.assign(track, {
      cellIndex: det.cellIndex,
      row: det.row,
      col: det.col,
      center: det.center,
      footprint: det.footprint,
      headingDeg: det.headingDeg,
      bboxNorm: det.bboxNorm,
      lastSeenAt: now,
      missed: 0,
    });
    track.samples = [...track.samples, toSample(det, now)].slice(
      -TRACK_MAX_SAMPLES,
    );
    kept.push(track);
  });

  detections.forEach((det, j) => {
    if (matchedDetections.has(j)) return;
    state.seq += 1;
    kept.push({
      id: `t${state.seq}`,
      cellIndex: det.cellIndex,
      row: det.row,
      col: det.col,
      center: det.center,
      footprint: det.footprint,
      headingDeg: det.headingDeg,
      bboxNorm: det.bboxNorm,
      firstSeenAt: now,
      lastSeenAt: now,
      stationarySince: now,
      missed: 0,
      state: TrackState.ARRIVING,
      samples: [toSample(det, now)],
      violationId: null,
    });
  });

  for (const track of kept) {
    if (track.lastSeenAt !== now) continue;
    const event = evaluate(track, now, rules, options.paused);
    if (event) events.push(event);
  }
  state.tracks = kept;
  return { state, events };
}
