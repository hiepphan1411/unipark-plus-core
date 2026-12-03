// Định danh chủ xe bằng nhiều bằng chứng: OCR biển số so với TẬP ĐÓNG các xe đang gửi trong bãi,
// kết hợp thời điểm vào cổng so với lúc xe xuất hiện ở vùng giám sát.

// Cặp ký tự OCR hay đọc nhầm trên biển số - thay thế giữa chúng chỉ tính 0.3 thay vì 1
const CONFUSABLE: readonly [string, string][] = [
  ['8', 'B'],
  ['0', 'D'],
  ['0', 'O'],
  ['1', '7'],
  ['1', 'I'],
  ['5', 'S'],
  ['2', 'Z'],
  ['6', 'G'],
  ['4', 'A'],
];
const CONFUSABLE_COST = 0.3;

export function normalizePlateText(plate: string): string {
  return plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function substitutionCost(a: string, b: string): number {
  if (a === b) return 0;
  return CONFUSABLE.some(
    ([x, y]) => (x === a && y === b) || (x === b && y === a),
  )
    ? CONFUSABLE_COST
    : 1;
}

export function weightedLevenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) =>
      i === 0 ? j : j === 0 ? i : 0,
    ),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + substitutionCost(a[i - 1], b[j - 1]),
      );
    }
  }
  return dp[a.length][b.length];
}

/** 1 = trùng khớp, 0 = khác hoàn toàn. */
export function plateSimilarity(ocr: string, plate: string): number {
  const a = normalizePlateText(ocr);
  const b = normalizePlateText(plate);
  if (!a || !b) return 0;
  return Math.max(
    0,
    1 - weightedLevenshtein(a, b) / Math.max(a.length, b.length),
  );
}

/**
 * Xe thường xuất hiện ở vùng đậu vài phút sau khi qua cổng. Vào cổng ngay trước lúc xuất hiện
 * → điểm cao; vào từ lâu (hoặc backend vừa khởi động lại nên mốc xuất hiện bị muộn) → điểm thấp.
 */
export const TIME_FLOOR = 0.2;
export function timeScore(entryTime: Date, firstSeenAt: number): number {
  const minutes = (firstSeenAt - entryTime.getTime()) / 60000;
  if (minutes < -1) return 0;
  return Math.max(TIME_FLOOR, 1 - Math.max(0, minutes) / 30);
}

export interface OpenSessionCandidate {
  sessionId: string;
  vehicleId: number;
  userId: number | null;
  plate: string;
  entryTime: Date;
}

export interface ScoredCandidate extends OpenSessionCandidate {
  score: number;
  ocrScore: number;
  timeScore: number;
}

const OCR_WEIGHT = 0.75;
const TIME_WEIGHT = 0.25;

export function rankCandidates(
  ocrText: string | null,
  candidates: readonly OpenSessionCandidate[],
  firstSeenAt: number,
): ScoredCandidate[] {
  return candidates
    .map((c) => {
      const ocrScore = ocrText ? plateSimilarity(ocrText, c.plate) : 0;
      const ts = timeScore(c.entryTime, firstSeenAt);
      // Không đọc được biển số thì chỉ còn bằng chứng thời gian - giảm một nửa để không tự trừ điểm
      const score = ocrText
        ? OCR_WEIGHT * ocrScore + TIME_WEIGHT * ts
        : 0.5 * ts;
      return { ...c, score, ocrScore, timeScore: ts };
    })
    .sort((a, b) => b.score - a.score);
}

export interface PlateReading {
  text: string | null;
  confidence: number;
}

/** Bỏ phiếu giữa nhiều lần chụp: cộng độ tin cậy theo từng chuỗi biển số đã chuẩn hoá. */
export function votePlate(readings: readonly PlateReading[]): PlateReading {
  const totals = new Map<string, { sum: number; count: number }>();
  for (const r of readings) {
    if (!r.text) continue;
    const key = normalizePlateText(r.text);
    if (!key) continue;
    const t = totals.get(key) ?? { sum: 0, count: 0 };
    t.sum += r.confidence;
    t.count += 1;
    totals.set(key, t);
  }
  let best: PlateReading = { text: null, confidence: 0 };
  let bestSum = 0;
  for (const [text, t] of totals) {
    if (t.sum > bestSum) {
      bestSum = t.sum;
      best = { text, confidence: t.sum / readings.length };
    }
  }
  return best;
}
