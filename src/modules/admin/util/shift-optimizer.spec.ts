import {
  isNightShift,
  RosterFixedShift,
  RosterGuard,
  RosterProblem,
  RosterRules,
  RosterShift,
  rotationRank,
  scoreRoster,
  solveRoster,
  weekdayOfDay,
  weekOfDay,
} from './shift-optimizer';
import { dayNumber, MINUTES_PER_DAY } from './shift-time.util';

const MONDAY = dayNumber('2026-11-02');
const RULES: RosterRules = {
  minRestMinutes: 12 * 60,
  maxMinutesPerWeek: 48 * 60,
  maxConsecutiveDays: 6,
};
const TEMPLATES: [number, number][] = [
  [6 * 60, 14 * 60],
  [14 * 60, 22 * 60],
  [22 * 60, 30 * 60],
];

function shift(day: number, start: number, end: number): RosterShift {
  const base = day * MINUTES_PER_DAY;
  return {
    day,
    start: base + start,
    end: base + end,
    night: isNightShift(base + start, base + end),
    weekend: weekdayOfDay(day) >= 5,
    rank: rotationRank(base + start),
  };
}

function guards(count: number): RosterGuard[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    unavailableDays: new Set<number>(),
  }));
}

function problem(
  guardList: RosterGuard[],
  days: number,
  options: { fixed?: RosterFixedShift[]; rules?: Partial<RosterRules> } = {},
): RosterProblem {
  const slots: RosterShift[] = [];
  for (let i = 0; i < days; i++)
    for (const [start, end] of TEMPLATES)
      slots.push(shift(MONDAY + i, start, end));
  return {
    guards: guardList,
    slots,
    fixed: options.fixed ?? [],
    periodStartDay: MONDAY,
    periodEndDay: MONDAY + days - 1,
    rules: { ...RULES, ...options.rules },
  };
}

// Kiểm độc lập với bộ tối ưu: không dùng lại evaluate() để bug ở đó không tự che cho nhau
function expectHardRulesHold(p: RosterProblem, assignment: (number | null)[]) {
  for (const guard of p.guards) {
    const own = p.slots
      .filter((_, i) => assignment[i] === guard.id)
      .sort((a, b) => a.start - b.start);
    own.forEach((s, i) => {
      expect(guard.unavailableDays.has(s.day)).toBe(false);
      if (i > 0)
        expect(s.start - own[i - 1].end).toBeGreaterThanOrEqual(
          p.rules.minRestMinutes,
        );
    });
    const perWeek = new Map<number, number>();
    for (const s of own)
      perWeek.set(
        weekOfDay(s.day),
        (perWeek.get(weekOfDay(s.day)) ?? 0) + s.end - s.start,
      );
    for (const total of perWeek.values())
      expect(total).toBeLessThanOrEqual(p.rules.maxMinutesPerWeek);

    const days = [...new Set(own.map((s) => s.day))].sort((a, b) => a - b);
    let run = 0;
    days.forEach((day, i) => {
      run = i > 0 && day === days[i - 1] + 1 ? run + 1 : 1;
      expect(run).toBeLessThanOrEqual(p.rules.maxConsecutiveDays);
    });
  }
}

describe('shift-optimizer', () => {
  it('nhận đúng ca đêm và thứ tự xoay ca', () => {
    expect(isNightShift(22 * 60, 30 * 60)).toBe(true);
    expect(isNightShift(6 * 60, 14 * 60)).toBe(false);
    expect(isNightShift(14 * 60, 22 * 60)).toBe(false);
    expect(isNightShift(18 * 60, 26 * 60)).toBe(true);
    expect(rotationRank(6 * 60)).toBeLessThan(rotationRank(14 * 60));
    expect(rotationRank(14 * 60)).toBeLessThan(rotationRank(22 * 60));
    expect(rotationRank(22 * 60)).toBeLessThan(rotationRank(2 * 60));
  });

  it('nhận đúng thứ trong tuần và ranh giới tuần', () => {
    expect(weekdayOfDay(MONDAY)).toBe(0);
    expect(weekdayOfDay(MONDAY + 6)).toBe(6);
    expect(weekOfDay(MONDAY + 6)).toBe(weekOfDay(MONDAY));
    expect(weekOfDay(MONDAY + 7)).toBe(weekOfDay(MONDAY) + 1);
  });

  it('4 bảo vệ phủ đủ 21 ca một tuần, không phạm ràng buộc cứng', async () => {
    const p = problem(guards(4), 7);
    const result = await solveRoster(p, { seed: 7 });

    expect(result.optimized.unfilled).toBe(0);
    expect(result.assignment.every((id) => id !== null)).toBe(true);
    expectHardRulesHold(p, result.assignment);
  });

  it('điểm sau tối ưu không kém bản tham lam và chia đều giờ, ca đêm', async () => {
    const p = problem(guards(5), 14);
    const result = await solveRoster(p, { seed: 11 });

    expect(result.optimized.cost).toBeLessThanOrEqual(result.baseline.cost);
    expect(result.optimized.unfilled).toBe(0);
    expect(result.optimized.hoursSpread).toBeLessThanOrEqual(8);
    expect(result.optimized.nightSpread).toBeLessThanOrEqual(1);
    expect(result.optimized.weekendSpread).toBeLessThanOrEqual(1);
    expectHardRulesHold(p, result.assignment);
  });

  it('thiếu người thì vẫn phủ tối đa, phần còn lại để trống', async () => {
    const p = problem(guards(3), 7);
    const result = await solveRoster(p, { seed: 3 });

    // 3 người, mỗi người trần 6 ca một tuần nên chỉ phủ được 18/21
    expect(result.optimized.unfilled).toBe(3);
    expectHardRulesHold(p, result.assignment);
  });

  it('tôn trọng ngày nghỉ đăng ký và giảm chỉ tiêu của người nghỉ nhiều', async () => {
    const list = guards(5);
    list[0] = {
      id: 1,
      unavailableDays: new Set([MONDAY, MONDAY + 1, MONDAY + 2]),
    };
    const p = problem(list, 7);
    const result = await solveRoster(p, { seed: 5 });

    expectHardRulesHold(p, result.assignment);
    const [onLeave, ...others] = result.load;
    expect(onLeave.targetMinutes).toBeLessThan(others[0].targetMinutes);
    expect(onLeave.minutes).toBeLessThan(others[0].minutes);
  });

  it('tính cả ca có sẵn: không xếp sát ca đêm ngay trước kỳ', async () => {
    const before = {
      ...shift(MONDAY - 1, 22 * 60, 30 * 60),
      guardId: 1,
      inPeriod: false,
    };
    const list = guards(4);
    const p = problem(list, 1, { fixed: [before] });
    const result = await solveRoster(p, { seed: 1 });

    // Ca sáng Thứ Hai 06:00 sát giờ tan ca đêm Chủ Nhật của bảo vệ #1
    expect(result.assignment[0]).not.toBe(1);
  });

  it('không đếm lại ca có sẵn đã vượt trần: chỉ chặn khi có ca mới trong tuần đó', async () => {
    const fixed = Array.from({ length: 7 }, (_, i) => ({
      ...shift(MONDAY - 7 + i, 6 * 60, 14 * 60),
      guardId: 1,
      inPeriod: false,
    }));
    const p = problem(guards(4), 7, { fixed });
    const result = await solveRoster(p, { seed: 2 });

    expect(result.optimized.unfilled).toBe(0);
    expectHardRulesHold(p, result.assignment);
  });

  it('chạy lại cùng seed cho cùng kết quả', async () => {
    const p = problem(guards(4), 7);
    const first = await solveRoster(p, { seed: 42, maxIterations: 5000 });
    const second = await solveRoster(p, { seed: 42, maxIterations: 5000 });
    expect(second.assignment).toEqual(first.assignment);
  });

  it('không có bảo vệ hoặc không có ô cần xếp thì trả rỗng', async () => {
    const noGuards = await solveRoster(problem([], 2), { seed: 1 });
    expect(noGuards.optimized.unfilled).toBe(6);

    const noSlots = await solveRoster(
      { ...problem(guards(2), 2), slots: [] },
      { seed: 1 },
    );
    expect(noSlots.assignment).toEqual([]);
  });

  // Chứng minh bộ giải đạt tối ưu toàn cục ở cỡ vét cạn được, thay vì chỉ "tốt hơn tham lam"
  it('khớp nghiệm tối ưu vét cạn trên bài nhỏ', async () => {
    const p = problem(guards(3), 2);
    const choices: (number | null)[] = [null, ...p.guards.map((g) => g.id)];
    const slotCount = p.slots.length;
    let optimum = Number.POSITIVE_INFINITY;
    const assignment: (number | null)[] = new Array<number | null>(
      slotCount,
    ).fill(null);
    const walk = (slot: number) => {
      if (slot === slotCount) {
        optimum = Math.min(optimum, scoreRoster(p, assignment).cost);
        return;
      }
      for (const choice of choices) {
        assignment[slot] = choice;
        walk(slot + 1);
      }
    };
    walk(0);

    const result = await solveRoster(p, { seed: 9 });
    expect(optimum).toBeLessThan(Number.POSITIVE_INFINITY);
    expect(result.optimized.cost).toBeCloseTo(optimum, 1);
  });
});
