import { MINUTES_PER_DAY } from './shift-time.util';

// ============================================================
// Bộ tối ưu xếp ca tự động - bài toán Nurse Rostering (NP-khó), không vét cạn được ở quy mô thật.
// Dựng lời giải khả thi bằng tham lam rồi cải thiện bằng Simulated Annealing, cùng seed cho cùng
// kết quả để tái lập được khi đối chiếu.
//
// Ràng buộc cứng không bao giờ bị vi phạm trong lúc tìm kiếm: trùng giờ, nghỉ tối thiểu giữa hai
// ca, trần giờ mỗi tuần, số ngày làm liên tiếp, ngày nghỉ đăng ký. Ca không ai nhận được thì để
// trống và phạt nặng, nhờ vậy thiếu người vẫn ra lịch phủ được nhiều nhất thay vì báo vô nghiệm.
// ============================================================

export interface RosterShift {
  day: number;
  start: number;
  end: number;
  night: boolean;
  weekend: boolean;
  /** Thứ tự xoay ca trong ngày: sáng < chiều < đêm */
  rank: number;
}

/** Ca đã có trong lịch: giữ nguyên, tính vào ràng buộc và độ công bằng */
export interface RosterFixedShift extends RosterShift {
  guardId: number;
  /** Ngoài kỳ xếp thì chỉ dùng để xét ràng buộc giáp ranh, không tính công bằng */
  inPeriod: boolean;
}

export interface RosterGuard {
  id: number;
  unavailableDays: ReadonlySet<number>;
}

export interface RosterRules {
  minRestMinutes: number;
  maxMinutesPerWeek: number;
  maxConsecutiveDays: number;
}

export interface RosterProblem {
  guards: RosterGuard[];
  slots: RosterShift[];
  fixed: RosterFixedShift[];
  periodStartDay: number;
  periodEndDay: number;
  rules: RosterRules;
}

export interface RosterOptions {
  seed: number;
  /** Dựng lời giải đầu theo thứ tự thời gian, dùng khi thiếu người phải luân phiên sát nhau */
  chronological?: boolean;
  maxIterations?: number;
  /** Chặn trên phòng máy chủ chậm: chạy không kịp thì nguội nhanh hơn để vẫn kết thúc trong quỹ này */
  timeBudgetMs?: number;
}

export interface RosterScore {
  cost: number;
  unfilled: number;
  hoursSpread: number;
  nightSpread: number;
  weekendSpread: number;
}

export interface RosterGuardLoad {
  guardId: number;
  shifts: number;
  minutes: number;
  nights: number;
  weekends: number;
  targetMinutes: number;
}

export interface RosterSolution {
  /** Id bảo vệ theo từng ô, null = không ai nhận được */
  assignment: (number | null)[];
  baseline: RosterScore;
  optimized: RosterScore;
  load: RosterGuardLoad[];
  iterations: number;
}

// Trọng số mục tiêu. Thiếu người phải trội hơn mọi tiêu chí khác cộng lại, sau đó ưu tiên công bằng
// rồi mới đến nhịp làm việc. Độ lệch giờ quy về số ca chuẩn để cùng thang với ca đêm, cuối tuần.
const WEIGHT = {
  unfilled: 1000,
  hours: 10,
  night: 8,
  weekend: 5,
  backwardRotation: 3,
  forwardRotation: 1,
  isolatedDayOff: 1,
  isolatedWorkDay: 2,
};

const STANDARD_SHIFT_MINUTES = 480;
const START_TEMPERATURE = 20;
const END_TEMPERATURE = 0.05;
const DEFAULT_TIME_BUDGET_MS = 3000;
const MAX_ITERATIONS = 600_000;
const MAX_BLOCK_DAYS = 4;
// Gọi đồng hồ tốn thời gian nên chỉ xem lại sau mỗi nhóm vòng lặp
const CLOCK_CHECK_EVERY = 128;
// Giữ mỗi lượt chiếm event loop ở mức một frame xử lý, không làm trễ lệnh mở barrier
const MAX_BUSY_MS = 8;

const UNASSIGNED = -1;

interface GuardTarget {
  minutes: number;
  nights: number;
  weekends: number;
}

interface ScheduleEntry extends RosterShift {
  fixed: boolean;
  inPeriod: boolean;
  /** Chỉ số tuần tính từ tuần sớm nhất, dùng làm chỉ số mảng đếm giờ */
  week: number;
}

interface Change {
  slot: number;
  to: number;
}

// Mulberry32: gọn và cho cùng dãy số trên mọi máy, Math.random không gieo seed được
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Thứ Hai đầu tuần: 01/01/1970 là Thứ Năm nên lệch 3 ngày */
export function weekOfDay(day: number): number {
  return Math.floor((day + 3) / 7);
}

/** 0 = Thứ Hai ... 6 = Chủ Nhật */
export function weekdayOfDay(day: number): number {
  return (((day + 3) % 7) + 7) % 7;
}

function minuteOfDay(absolute: number): number {
  return ((absolute % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

// Mốc 22:00 và 06:00 tính từ 00:00 ngày bắt đầu ca; ca dài nhất 24 giờ nên chỉ cần xét ba đoạn đêm
const NIGHT_WINDOWS = [
  [-120, 360],
  [1320, 1800],
  [2760, 3240],
];

/** Theo Bộ luật Lao động giờ đêm là 22:00-06:00; ca có từ nửa thời lượng trở lên rơi vào đó là ca đêm */
export function isNightShift(start: number, end: number): boolean {
  const from = minuteOfDay(start);
  const to = from + (end - start);
  const nightMinutes = NIGHT_WINDOWS.reduce(
    (sum, [windowStart, windowEnd]) =>
      sum + Math.max(0, Math.min(to, windowEnd) - Math.max(from, windowStart)),
    0,
  );
  return nightMinutes * 2 >= end - start;
}

/** Xoay ca thuận tính từ 06:00: ca sáng hạng thấp nhất, ca khuya hạng cao nhất */
export function rotationRank(start: number): number {
  return (minuteOfDay(start) - 360 + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

/**
 * Đánh giá lịch chạy hàng trăm nghìn lần mỗi lần giải nên không cấp phát: danh sách ô của mỗi người
 * luôn tăng dần, mà ô đã sắp theo giờ bắt đầu, nên trộn tuyến tính với ca có sẵn vào bộ đệm dùng lại.
 */
class RosterModel {
  readonly targets: GuardTarget[];
  private readonly slotEntries: ScheduleEntry[];
  private readonly fixedByGuard: ScheduleEntry[][];
  private readonly blocked: Uint8Array[];
  private readonly weekMinutes: Int32Array;
  private readonly weekHasNew: Uint8Array;
  private readonly merged: ScheduleEntry[] = [];

  constructor(readonly problem: RosterProblem) {
    const days = [
      problem.periodStartDay,
      problem.periodEndDay,
      ...problem.fixed.map((s) => s.day),
    ];
    const baseWeek = weekOfDay(Math.min(...days));
    const weekCount = weekOfDay(Math.max(...days)) - baseWeek + 1;
    this.weekMinutes = new Int32Array(weekCount);
    this.weekHasNew = new Uint8Array(weekCount);

    this.slotEntries = problem.slots.map((slot) => ({
      ...slot,
      fixed: false,
      inPeriod: true,
      week: weekOfDay(slot.day) - baseWeek,
    }));

    const indexById = new Map(problem.guards.map((g, i) => [g.id, i]));
    this.fixedByGuard = problem.guards.map(() => []);
    for (const shift of problem.fixed) {
      const index = indexById.get(shift.guardId);
      if (index === undefined) continue;
      this.fixedByGuard[index].push({
        ...shift,
        fixed: true,
        week: weekOfDay(shift.day) - baseWeek,
      });
    }
    this.fixedByGuard.forEach((list) => list.sort((a, b) => a.start - b.start));

    this.blocked = problem.guards.map((guard) =>
      Uint8Array.from(problem.slots, (slot) =>
        guard.unavailableDays.has(slot.day) ? 1 : 0,
      ),
    );
    this.targets = this.computeTargets();
  }

  isBlocked(guard: number, slot: number): boolean {
    return this.blocked[guard][slot] === 1;
  }

  // Chia chỉ tiêu theo số ngày làm được: người xin nghỉ nhiều không bị thuật toán bù ca cho đủ
  private computeTargets(): GuardTarget[] {
    const { guards, slots, fixed, periodStartDay, periodEndDay } = this.problem;
    const selected = new Set(guards.map((g) => g.id));
    const kept = fixed.filter((s) => s.inPeriod && selected.has(s.guardId));
    const demand = [...slots, ...kept];
    const totalMinutes = demand.reduce((sum, s) => sum + s.end - s.start, 0);
    const totalNights = demand.filter((s) => s.night).length;
    const totalWeekends = demand.filter((s) => s.weekend).length;

    const capacity = guards.map((guard) => {
      let days = 0;
      let weekendDays = 0;
      for (let day = periodStartDay; day <= periodEndDay; day++) {
        if (guard.unavailableDays.has(day)) continue;
        days++;
        if (weekdayOfDay(day) >= 5) weekendDays++;
      }
      return { days, weekendDays };
    });
    const allDays = capacity.reduce((sum, c) => sum + c.days, 0) || 1;
    const allWeekendDays =
      capacity.reduce((sum, c) => sum + c.weekendDays, 0) || 1;

    return capacity.map((c) => ({
      minutes: (totalMinutes * c.days) / allDays,
      nights: (totalNights * c.days) / allDays,
      weekends: (totalWeekends * c.weekendDays) / allWeekendDays,
    }));
  }

  /** Điểm phạt lịch của một bảo vệ, Infinity nếu phạm ràng buộc cứng. slotIds phải tăng dần */
  evaluate(guard: number, slotIds: readonly number[]): number {
    const count = this.merge(guard, slotIds);
    if (!this.isFeasible(count)) return Number.POSITIVE_INFINITY;
    return this.softCost(guard, count);
  }

  private merge(guard: number, slotIds: readonly number[]): number {
    const fixed = this.fixedByGuard[guard];
    const { merged, slotEntries } = this;
    let i = 0;
    let j = 0;
    let count = 0;
    while (i < fixed.length || j < slotIds.length) {
      const takeFixed =
        j >= slotIds.length ||
        (i < fixed.length && fixed[i].start <= slotEntries[slotIds[j]].start);
      merged[count++] = takeFixed ? fixed[i++] : slotEntries[slotIds[j++]];
    }
    return count;
  }

  // Cặp ca đều có sẵn thì bỏ qua: admin đã chủ động xếp vậy, không phải lỗi của lần chạy này
  private isFeasible(count: number): boolean {
    const { merged, weekMinutes, weekHasNew } = this;
    const { minRestMinutes, maxMinutesPerWeek, maxConsecutiveDays } =
      this.problem.rules;

    let latestEnd = Number.NEGATIVE_INFINITY;
    let latestFixed = true;
    let runLength = 0;
    let runHasNew = false;
    let previousDay = Number.NEGATIVE_INFINITY;
    weekMinutes.fill(0);
    weekHasNew.fill(0);

    for (let i = 0; i < count; i++) {
      const entry = merged[i];
      const bothFixed = entry.fixed && latestFixed;
      if (!bothFixed && entry.start - latestEnd < minRestMinutes) return false;
      if (entry.end > latestEnd) {
        latestEnd = entry.end;
        latestFixed = entry.fixed;
      }

      weekMinutes[entry.week] += entry.end - entry.start;
      if (!entry.fixed) weekHasNew[entry.week] = 1;

      if (entry.day !== previousDay) {
        runLength = entry.day === previousDay + 1 ? runLength + 1 : 1;
        if (runLength === 1) runHasNew = false;
        previousDay = entry.day;
      }
      if (!entry.fixed) runHasNew = true;
      if (runLength > maxConsecutiveDays && runHasNew) return false;
    }

    for (let week = 0; week < weekMinutes.length; week++) {
      if (weekHasNew[week] && weekMinutes[week] > maxMinutesPerWeek)
        return false;
    }
    return true;
  }

  private softCost(guard: number, count: number): number {
    const { merged } = this;
    const target = this.targets[guard];
    let totalMinutes = 0;
    let nights = 0;
    let weekends = 0;
    let pattern = 0;
    let previousDay = Number.NEGATIVE_INFINITY;
    let previousRank = 0;
    let beforePreviousDay = Number.NEGATIVE_INFINITY;

    for (let i = 0; i < count; i++) {
      const entry = merged[i];
      if (!entry.inPeriod) continue;
      totalMinutes += entry.end - entry.start;
      if (entry.night) nights++;
      if (entry.weekend) weekends++;
      if (entry.day === previousDay) continue;

      const gap = entry.day - previousDay;
      if (gap === 1) {
        if (entry.rank < previousRank) pattern += WEIGHT.backwardRotation;
        else if (entry.rank > previousRank) pattern += WEIGHT.forwardRotation;
      } else if (gap === 2) {
        pattern += WEIGHT.isolatedDayOff;
      }
      // Ngày làm lẻ loi kẹp giữa hai đợt nghỉ: chỉ tính ở giữa kỳ, đầu kỳ chưa biết hôm trước
      if (
        gap > 1 &&
        previousDay - beforePreviousDay > 1 &&
        Number.isFinite(beforePreviousDay)
      )
        pattern += WEIGHT.isolatedWorkDay;

      beforePreviousDay = previousDay;
      previousDay = entry.day;
      previousRank = entry.rank;
    }

    const hourGap = (totalMinutes - target.minutes) / STANDARD_SHIFT_MINUTES;
    return (
      WEIGHT.hours * hourGap * hourGap +
      WEIGHT.night * (nights - target.nights) ** 2 +
      WEIGHT.weekend * (weekends - target.weekends) ** 2 +
      pattern
    );
  }

  load(guard: number, slotIds: readonly number[]): RosterGuardLoad {
    const count = this.merge(guard, slotIds);
    const entries = this.merged.slice(0, count).filter((e) => e.inPeriod);
    return {
      guardId: this.problem.guards[guard].id,
      shifts: entries.length,
      minutes: entries.reduce((sum, e) => sum + e.end - e.start, 0),
      nights: entries.filter((e) => e.night).length,
      weekends: entries.filter((e) => e.weekend).length,
      targetMinutes: Math.round(this.targets[guard].minutes),
    };
  }
}

function spread(values: number[]): number {
  return values.length ? Math.max(...values) - Math.min(...values) : 0;
}

function scoreOf(model: RosterModel, owned: number[][], unfilled: number) {
  const loads = owned.map((slots, guard) => model.load(guard, slots));
  const cost = owned.reduce(
    (sum, slots, guard) => sum + model.evaluate(guard, slots),
    unfilled * WEIGHT.unfilled,
  );
  const score: RosterScore = {
    cost: Math.round(cost * 100) / 100,
    unfilled,
    hoursSpread: spread(loads.map((l) => l.minutes)) / 60,
    nightSpread: spread(loads.map((l) => l.nights)),
    weekendSpread: spread(loads.map((l) => l.weekends)),
  };
  return { score, loads };
}

// Duyệt theo chỉ số tăng dần nên danh sách của mỗi người tự đúng thứ tự evaluate() cần
function ownedSlots(guardCount: number, owner: Int32Array): number[][] {
  const owned: number[][] = Array.from({ length: guardCount }, () => []);
  owner.forEach((guard, slot) => {
    if (guard !== UNASSIGNED) owned[guard].push(slot);
  });
  return owned;
}

function unfilledSlots(owner: Int32Array): number[] {
  const result: number[] = [];
  owner.forEach((guard, slot) => {
    if (guard === UNASSIGNED) result.push(slot);
  });
  return result;
}

function insertSorted(list: number[], value: number): void {
  let index = list.length;
  while (index > 0 && list[index - 1] > value) index--;
  list.splice(index, 0, value);
}

/** Sắp ô theo giờ bắt đầu, trả kèm vị trí gốc để ánh xạ kết quả về đúng thứ tự người gọi truyền vào */
function sortSlots(problem: RosterProblem) {
  const order = problem.slots
    .map((_, index) => index)
    .sort((a, b) => problem.slots[a].start - problem.slots[b].start || a - b);
  const sorted: RosterProblem = {
    ...problem,
    slots: order.map((index) => problem.slots[index]),
  };
  return { sorted, order };
}

/** Chấm một phương án cho trước theo đúng hàm mục tiêu của bộ tối ưu, Infinity nếu phạm ràng buộc */
export function scoreRoster(
  problem: RosterProblem,
  assignment: (number | null)[],
): RosterScore {
  const { sorted, order } = sortSlots(problem);
  const model = new RosterModel(sorted);
  const indexById = new Map(problem.guards.map((g, i) => [g.id, i]));
  const owner = Int32Array.from(order, (index) => {
    const id = assignment[index];
    return id === null ? UNASSIGNED : indexById.get(id)!;
  });
  const blocked = Array.from(owner).some(
    (guard, slot) => guard !== UNASSIGNED && model.isBlocked(guard, slot),
  );
  const { score } = scoreOf(
    model,
    ownedSlots(problem.guards.length, owner),
    unfilledSlots(owner).length,
  );
  return blocked ? { ...score, cost: Number.POSITIVE_INFINITY } : score;
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Nhường event loop khi đã chiếm đủ lâu - gọi ở mọi vòng lặp dài của bộ giải
function createPacer(): () => Promise<void> {
  let lastYieldAt = Date.now();
  return async () => {
    if (Date.now() - lastYieldAt < MAX_BUSY_MS) return;
    await new Promise((resolve) => setImmediate(resolve));
    lastYieldAt = Date.now();
  };
}

// Ô khó nhất (ít người nhận được, ca đêm, cuối tuần) xếp trước, mỗi ô chọn người làm tăng điểm phạt ít nhất.
// Thiếu người thì lịch phủ kín chỉ còn đúng kiểu luân phiên từng ca, xếp theo độ khó sẽ phá nhịp đó và
// annealing khó gỡ lại, nên đi theo thời gian: mỗi ô bị giờ nghỉ ép về người vừa nghỉ đủ, tự ra nhịp đúng
async function greedyAssign(
  model: RosterModel,
  random: () => number,
  pace: () => Promise<void>,
  chronological = false,
): Promise<Int32Array> {
  const { guards, slots } = model.problem;
  const guardIndexes = guards.map((_, i) => i);
  const available = slots.map(
    (_, slot) => guardIndexes.filter((g) => !model.isBlocked(g, slot)).length,
  );
  const indexes = slots.map((_, i) => i);
  const order = chronological
    ? indexes
    : shuffled(indexes, random).sort(
        (a, b) =>
          available[a] - available[b] ||
          Number(slots[b].night) - Number(slots[a].night) ||
          Number(slots[b].weekend) - Number(slots[a].weekend),
      );

  const owner = new Int32Array(slots.length).fill(UNASSIGNED);
  const owned: number[][] = guards.map(() => []);
  const cost = guards.map((_, g) => model.evaluate(g, []));

  for (const slot of order) {
    await pace();
    let bestGuard = UNASSIGNED;
    let bestCost = Number.POSITIVE_INFINITY;
    let bestDelta = Number.POSITIVE_INFINITY;
    for (const guard of shuffled(guardIndexes, random)) {
      if (model.isBlocked(guard, slot)) continue;
      const trial = [...owned[guard]];
      insertSorted(trial, slot);
      const candidate = model.evaluate(guard, trial);
      const delta = candidate - cost[guard];
      if (delta < bestDelta) {
        bestDelta = delta;
        bestCost = candidate;
        bestGuard = guard;
      }
    }
    if (bestGuard === UNASSIGNED) continue;
    owner[slot] = bestGuard;
    insertSorted(owned[bestGuard], slot);
    cost[bestGuard] = bestCost;
  }
  return owner;
}

class MoveProposer {
  private readonly slotsByDay: number[][];

  constructor(
    private readonly model: RosterModel,
    private readonly random: () => number,
  ) {
    const days = new Map<number, number[]>();
    model.problem.slots.forEach((slot, id) => {
      const list = days.get(slot.day) ?? [];
      list.push(id);
      days.set(slot.day, list);
    });
    this.slotsByDay = [...days.keys()]
      .sort((a, b) => a - b)
      .map((day) => days.get(day)!);
  }

  private pick(limit: number): number {
    return Math.floor(this.random() * limit);
  }

  propose(owner: Int32Array, unfilled: number[]): Change[] {
    const roll = this.random();
    if (roll < 0.45) return this.reassign(owner, unfilled);
    if (roll < 0.85) return this.swap(owner);
    return this.blockSwap(owner);
  }

  private reassign(owner: Int32Array, unfilled: number[]): Change[] {
    const slot =
      unfilled.length > 0 && this.random() < 0.5
        ? unfilled[this.pick(unfilled.length)]
        : this.pick(owner.length);
    const to = this.pick(this.model.problem.guards.length);
    return owner[slot] === to ? [] : [{ slot, to }];
  }

  // Ô trống cũng được đổi: nhường ô đang kẹt cho người khác là đường duy nhất gỡ thế bí về độ phủ
  private swap(owner: Int32Array): Change[] {
    const first = this.pick(owner.length);
    const second = this.pick(owner.length);
    if (owner[first] === owner[second]) return [];
    return [
      { slot: first, to: owner[second] },
      { slot: second, to: owner[first] },
    ];
  }

  // Đổi nguyên một chuỗi ngày giữa hai người: đổi lẻ từng ô thường vướng ràng buộc nghỉ giữa ca
  private blockSwap(owner: Int32Array): Change[] {
    const guardCount = this.model.problem.guards.length;
    const a = this.pick(guardCount);
    const b = this.pick(guardCount);
    if (a === b) return [];
    const firstDay = this.pick(this.slotsByDay.length);
    const lastDay = Math.min(
      firstDay + this.pick(MAX_BLOCK_DAYS),
      this.slotsByDay.length - 1,
    );
    const changes: Change[] = [];
    for (let day = firstDay; day <= lastDay; day++) {
      for (const slot of this.slotsByDay[day]) {
        if (owner[slot] === a) changes.push({ slot, to: b });
        else if (owner[slot] === b) changes.push({ slot, to: a });
      }
    }
    return changes;
  }
}

function defaultIterations(problem: RosterProblem): number {
  const size = problem.slots.length * problem.guards.length;
  return Math.min(MAX_ITERATIONS, 120_000 + size * 300);
}

/**
 * Bất đồng bộ có chủ đích: core dùng chung event loop với luồng cổng (MQTT), chạy liền mạch sẽ
 * làm xe chờ ở barrier, nên cứ vài mili-giây lại nhường lượt.
 *
 * Nhiệt độ theo tiến độ thật (lấy phần lớn hơn giữa số vòng và thời gian): máy chậm thì nguội sớm
 * hơn chứ không bị cắt khi còn nóng, vì cắt ở nhiệt độ cao là gần như chưa tối ưu gì. Máy đủ nhanh
 * thì tiến độ chỉ phụ thuộc số vòng nên cùng seed vẫn ra cùng kết quả.
 */
export async function solveRoster(
  problem: RosterProblem,
  options: RosterOptions,
): Promise<RosterSolution> {
  const { sorted, order } = sortSlots(problem);
  const model = new RosterModel(sorted);
  const random = createRandom(options.seed);
  const guardCount = sorted.guards.length;
  const pace = createPacer();

  const owner = await greedyAssign(model, random, pace, options.chronological);
  const owned = ownedSlots(guardCount, owner);
  let unfilled = unfilledSlots(owner);
  const baseline = scoreOf(model, owned, unfilled.length).score;

  const cost = owned.map((slots, guard) => model.evaluate(guard, slots));
  let currentCost =
    cost.reduce((sum, c) => sum + c, 0) + unfilled.length * WEIGHT.unfilled;
  let bestCost = currentCost;
  const best = owner.slice();

  const maxIterations = options.maxIterations ?? defaultIterations(sorted);
  const timeBudget = options.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS;
  const coolingRange = END_TEMPERATURE / START_TEMPERATURE;
  const proposer = new MoveProposer(model, random);
  const nextLists: (number[] | null)[] = new Array<number[] | null>(
    guardCount,
  ).fill(null);
  const nextCost = new Float64Array(guardCount);
  const touched: number[] = [];

  const listOf = (guard: number): number[] => {
    let list = nextLists[guard];
    if (!list) {
      list = owned[guard].slice();
      nextLists[guard] = list;
      touched.push(guard);
    }
    return list;
  };

  const startedAt = Date.now();
  let temperature = START_TEMPERATURE;
  let iterations = 0;
  const searchable = sorted.slots.length > 0 && guardCount > 0;

  for (; searchable && iterations < maxIterations; iterations++) {
    if (iterations % CLOCK_CHECK_EVERY === 0) {
      const progress = Math.max(
        iterations / maxIterations,
        (Date.now() - startedAt) / timeBudget,
      );
      if (progress >= 1) break;
      temperature = START_TEMPERATURE * Math.pow(coolingRange, progress);
      await pace();
    }

    const changes = proposer.propose(owner, unfilled);
    if (changes.length === 0) continue;

    let allowed = true;
    let filledDelta = 0;
    for (const { slot, to } of changes) {
      if (to !== UNASSIGNED && model.isBlocked(to, slot)) allowed = false;
      filledDelta += Number(to !== UNASSIGNED);
      filledDelta -= Number(owner[slot] !== UNASSIGNED);
    }
    if (!allowed) continue;

    touched.length = 0;
    for (const { slot, to } of changes) {
      const from = owner[slot];
      if (from !== UNASSIGNED) {
        const list = listOf(from);
        list.splice(list.indexOf(slot), 1);
      }
      if (to !== UNASSIGNED) insertSorted(listOf(to), slot);
    }

    let delta = -filledDelta * WEIGHT.unfilled;
    for (const guard of touched) {
      nextCost[guard] = model.evaluate(guard, nextLists[guard]!);
      delta += nextCost[guard] - cost[guard];
    }

    const accepted =
      Number.isFinite(delta) &&
      (delta <= 0 || random() < Math.exp(-delta / temperature));

    if (accepted) {
      for (const { slot, to } of changes) owner[slot] = to;
      for (const guard of touched) {
        owned[guard] = nextLists[guard]!;
        cost[guard] = nextCost[guard];
      }
      if (filledDelta !== 0 || unfilled.length > 0)
        unfilled = unfilledSlots(owner);
      currentCost += delta;
      if (currentCost < bestCost - 1e-9) {
        bestCost = currentCost;
        best.set(owner);
      }
    }
    for (const guard of touched) nextLists[guard] = null;
  }

  const final = scoreOf(
    model,
    ownedSlots(guardCount, best),
    unfilledSlots(best).length,
  );
  const assignment = new Array<number | null>(best.length).fill(null);
  best.forEach((guard, slot) => {
    assignment[order[slot]] =
      guard === UNASSIGNED ? null : sorted.guards[guard].id;
  });
  return {
    assignment,
    baseline,
    optimized: final.score,
    load: final.loads,
    iterations,
  };
}
