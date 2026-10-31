export const DAY_MS = 86_400_000;
export const MINUTES_PER_DAY = 1440;

const VIETNAM_OFFSET_MS = 7 * 3_600_000;

export interface ShiftTimes {
  shiftDate: string;
  startTime: string;
  endTime: string;
}

export function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / DAY_MS;
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** 2026-11-02 -> 02/11/2026 cho nội dung thông báo */
export function formatShiftDate(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

export function minutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

// Khoảng phút tuyệt đối của ca - ca qua đêm kéo sang ngày sau nên so trùng được với ca hôm sau
export function interval(shift: ShiftTimes): [number, number] {
  const base = dayNumber(shift.shiftDate) * MINUTES_PER_DAY;
  const start = minutes(shift.startTime);
  let end = minutes(shift.endTime);
  if (end <= start) end += MINUTES_PER_DAY;
  return [base + start, base + end];
}

export function overlaps(a: ShiftTimes, b: ShiftTimes): boolean {
  const [aStart, aEnd] = interval(a);
  const [bStart, bEnd] = interval(b);
  return aStart < bEnd && bStart < aEnd;
}

// Giờ ca lưu theo giờ VN, không theo múi giờ máy chủ. VN không đổi giờ nên chỉ cần cộng lệch cố định,
// kết quả cùng thang với interval() để so trực tiếp
export function vietnamNow(now = new Date()): {
  date: string;
  absoluteMinutes: number;
} {
  const shifted = now.getTime() + VIETNAM_OFFSET_MS;
  return {
    date: new Date(shifted).toISOString().slice(0, 10),
    absoluteMinutes: Math.floor(shifted / 60_000),
  };
}
