import { median } from './geometry.util';
import { MonitorRules, ViolationReason } from './parking-monitor.constants';

/** Số đo thô của 1 xe so với ô của nó (AI service trả về). */
export interface DeviationMetrics {
  dTheta: number;
  signedDev: number;
  lateral: number;
  outside: number;
  neighbor: number;
  aisle: number;
  noParking: boolean;
}

export type ViolationLevel = 0 | 1 | 2 | 3;

export interface PdiResult {
  pdi: number;
  level: ViolationLevel;
  reason: ViolationReason | null;
}

/**
 * PDI (Parking Deviation Index) = tiêu chí tệ nhất sau khi chuẩn hoá theo ngưỡng:
 *   PDI = max(Δθ/θ_tol, δ/δ_tol, r_out/o_tol)
 * PDI ≤ 1 là đúng quy định. Chiếm 2 ô, lấn lối đi, đậu ô cấm là mức 3 bất kể PDI.
 */
export function evaluatePdi(
  m: DeviationMetrics,
  rules: MonitorRules,
): PdiResult {
  const parts: [ViolationReason, number][] = [
    [ViolationReason.ANGLE, m.dTheta / rules.angleToleranceDeg],
    [ViolationReason.LATERAL, m.lateral / rules.lateralTolerance],
    [ViolationReason.OUTSIDE, m.outside / rules.outsideTolerance],
  ];
  const [worstReason, pdi] = parts.reduce((a, b) => (b[1] > a[1] ? b : a));

  if (m.noParking) {
    return { pdi, level: 3, reason: ViolationReason.NO_PARKING };
  }
  if (m.aisle > rules.aisleTolerance) {
    return { pdi, level: 3, reason: ViolationReason.AISLE };
  }
  if (m.neighbor >= rules.twoSlotRatio) {
    return { pdi, level: 3, reason: ViolationReason.TWO_SLOTS };
  }
  return {
    pdi,
    level: levelFromPdi(pdi, rules),
    reason: pdi > 1 ? worstReason : null,
  };
}

export function levelFromPdi(pdi: number, rules: MonitorRules): ViolationLevel {
  if (pdi <= 1) return 0;
  if (pdi <= rules.pdiLevel2) return 1;
  if (pdi <= rules.pdiLevel3) return 2;
  return 3;
}

export interface SampleLike {
  pdi: number;
  level: ViolationLevel;
  reason: ViolationReason | null;
}

/**
 * Mức vi phạm chốt lúc hết ân hạn: lấy PDI TRUNG VỊ (không lấy đỉnh) để 1 mẫu nhiễu không đẩy
 * mức phạt lên; lỗi đặc biệt (lấn lối đi, chiếm 2 ô, ô cấm) chỉ tính khi xuất hiện ở đa số mẫu.
 */
export function aggregateSamples(
  samples: readonly SampleLike[],
  rules: MonitorRules,
): PdiResult {
  if (samples.length === 0) return { pdi: 0, level: 0, reason: null };
  const special = [
    ViolationReason.NO_PARKING,
    ViolationReason.AISLE,
    ViolationReason.TWO_SLOTS,
  ];
  for (const reason of special) {
    const count = samples.filter((s) => s.reason === reason).length;
    if (count * 2 > samples.length) {
      return { pdi: median(samples.map((s) => s.pdi)), level: 3, reason };
    }
  }
  const pdi = median(samples.map((s) => s.pdi));
  const level = levelFromPdi(pdi, rules);
  const reasons = samples
    .map((s) => s.reason)
    .filter((r): r is ViolationReason => r !== null);
  const reason =
    level === 0 || reasons.length === 0
      ? null
      : reasons.sort(
          (a, b) =>
            reasons.filter((r) => r === b).length -
            reasons.filter((r) => r === a).length,
        )[0];
  return { pdi, level, reason };
}

/**
 * Điều chỉnh mức cuối cùng:
 * - bị ép bởi xe bên cạnh đến trước → giảm 1 mức (mức 1 thì miễn)
 * - tái phạm nhiều lần trong 30 ngày → tăng 1 mức (tối đa 3)
 */
export function adjustLevel(
  level: ViolationLevel,
  options: { forced: boolean; repeatOffender: boolean },
): ViolationLevel {
  let result = level as number;
  if (options.forced) result -= 1;
  else if (options.repeatOffender) result += 1;
  return Math.max(0, Math.min(3, result)) as ViolationLevel;
}
