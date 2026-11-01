// Hình học phẳng trên mặt sàn (cm) - chỉ cần đa giác lồi vì ô và vết xe đều là hình chữ nhật

export type Vec2 = [number, number];

export function polygonArea(poly: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

function signedArea(poly: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

function ccw(poly: readonly Vec2[]): Vec2[] {
  return signedArea(poly) < 0 ? [...poly].reverse() : [...poly];
}

/** Sutherland–Hodgman: cắt đa giác `subject` bởi đa giác lồi `clip`. */
export function clipConvex(
  subject: readonly Vec2[],
  clip: readonly Vec2[],
): Vec2[] {
  const clipCcw = ccw(clip);
  let output: Vec2[] = ccw(subject);
  for (let i = 0; i < clipCcw.length && output.length > 0; i++) {
    const a = clipCcw[i];
    const b = clipCcw[(i + 1) % clipCcw.length];
    const inside = (p: Vec2) =>
      (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0;
    const intersect = (p: Vec2, q: Vec2): Vec2 => {
      const a1 = b[1] - a[1];
      const b1 = a[0] - b[0];
      const c1 = a1 * a[0] + b1 * a[1];
      const a2 = q[1] - p[1];
      const b2 = p[0] - q[0];
      const c2 = a2 * p[0] + b2 * p[1];
      const det = a1 * b2 - a2 * b1;
      if (Math.abs(det) < 1e-12) return q;
      return [(c1 * b2 - c2 * b1) / det, (a1 * c2 - a2 * c1) / det];
    };
    const input = output;
    output = [];
    for (let j = 0; j < input.length; j++) {
      const current = input[j];
      const prev = input[(j + input.length - 1) % input.length];
      if (inside(current)) {
        if (!inside(prev)) output.push(intersect(prev, current));
        output.push(current);
      } else if (inside(prev)) {
        output.push(intersect(prev, current));
      }
    }
  }
  return output;
}

export function intersectionArea(
  a: readonly Vec2[],
  b: readonly Vec2[],
): number {
  const clipped = clipConvex(a, b);
  return clipped.length >= 3 ? polygonArea(clipped) : 0;
}

export function iou(a: readonly Vec2[], b: readonly Vec2[]): number {
  const inter = intersectionArea(a, b);
  const union = polygonArea(a) + polygonArea(b) - inter;
  return union > 0 ? inter / union : 0;
}

export function centroid(poly: readonly Vec2[]): Vec2 {
  const n = poly.length || 1;
  return [
    poly.reduce((s, p) => s + p[0], 0) / n,
    poly.reduce((s, p) => s + p[1], 0) / n,
  ];
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** Hiệu có dấu giữa 2 góc trục, trong [-90, 90): 179° và 1° chỉ lệch nhau 2°. */
export function axialSignedDiff(aDeg: number, bDeg: number): number {
  return ((((aDeg - bDeg + 90) % 180) + 180) % 180) - 90;
}

/**
 * Trung bình góc trục bằng kỹ thuật nhân đôi góc. Trả `resultant` trong [0,1]:
 * gần 1 nghĩa là các lần đo nhất quán, thấp là đo dao động (bị che, nhận nhầm).
 */
export function axialMean(anglesDeg: readonly number[]): {
  meanDeg: number;
  resultant: number;
} {
  if (anglesDeg.length === 0) return { meanDeg: 0, resultant: 0 };
  let c = 0;
  let s = 0;
  for (const a of anglesDeg) {
    const rad = (a * Math.PI) / 90;
    c += Math.cos(rad);
    s += Math.sin(rad);
  }
  const meanDeg = ((((Math.atan2(s, c) * 90) / Math.PI) % 180) + 180) % 180;
  return { meanDeg, resultant: Math.hypot(c, s) / anglesDeg.length };
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
