import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import { AdminUserRepository } from '../data-access/admin-user.repository';
import { GuardLeaveRepository } from '../data-access/guard-leave.repository';
import { GuardShift } from '../data-access/guard-shift.entity';
import { GuardShiftRepository } from '../data-access/guard-shift.repository';
import {
  AutoScheduleApplyDto,
  AutoScheduleApplyResultDto,
  AutoSchedulePreviewDto,
  AutoScheduleResultDto,
  AutoUnfilledShiftDto,
  ShiftTemplateDto,
} from '../dto/admin-shift-scheduler.dto';
import {
  AdminErrorMessage,
  AUTO_SHIFT_NOTE,
  DEFAULT_MAX_CONSECUTIVE_DAYS,
  DEFAULT_MAX_HOURS_PER_WEEK,
  DEFAULT_MIN_REST_HOURS,
  FAIR_SHARE_MIN_REST_HOURS,
  MAX_AUTO_SCHEDULE_DAYS,
  MAX_AUTO_SCHEDULE_SLOTS,
  ShiftKind,
} from '../util/admin.constants';
import {
  isNightShift,
  RosterFixedShift,
  RosterProblem,
  RosterRules,
  RosterShift,
  rotationRank,
  solveRoster,
  weekdayOfDay,
  weekOfDay,
} from '../util/shift-optimizer';
import {
  addDays,
  dayNumber,
  formatShiftDate,
  interval,
  overlaps,
  vietnamNow,
} from '../util/shift-time.util';
import { AdminAuditService } from './admin-audit.service';
import { GuardShiftNotifier } from './guard-shift-notifier.service';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

// Đủ một tuần hai bên kỳ: trần giờ tuần và số ngày liên tiếp phải tính cả ca sát biên
const CONTEXT_DAYS = 7;

interface Slot extends RosterShift {
  date: string;
  template: ShiftTemplateDto;
}

function toRosterShift(times: {
  shiftDate: string;
  startTime: string;
  endTime: string;
}): RosterShift {
  const [start, end] = interval(times);
  const day = dayNumber(times.shiftDate);
  return {
    day,
    start,
    end,
    night: isNightShift(start, end),
    weekend: weekdayOfDay(day) >= 5,
    rank: rotationRank(start),
  };
}

// Admin đã đồng ý chia đều nên phủ lịch được ưu tiên hơn trần giờ, nhưng trùng giờ, ngày nghỉ và
// giờ nghỉ tối thiểu vẫn giữ: ba thứ này là giới hạn thật của con người, không nới đến vô lý được
function fairShareRules(rules: RosterRules): RosterRules {
  return {
    minRestMinutes: Math.min(
      rules.minRestMinutes,
      FAIR_SHARE_MIN_REST_HOURS * 60,
    ),
    maxMinutesPerWeek: Number.MAX_SAFE_INTEGER,
    maxConsecutiveDays: Number.MAX_SAFE_INTEGER,
  };
}

function sameLocation(shift: GuardShift, template: ShiftTemplateDto): boolean {
  const wanted = template.location?.trim();
  return !wanted || shift.location?.trim() === wanted;
}

@Injectable()
export class AdminShiftSchedulerService {
  constructor(
    private readonly repository: GuardShiftRepository,
    private readonly userRepository: AdminUserRepository,
    private readonly audit: AdminAuditService,
    private readonly leaveRepository: GuardLeaveRepository,
    private readonly notifier: GuardShiftNotifier,
  ) {}

  // #region Xem trước lịch tự xếp
  async preview(dto: AutoSchedulePreviewDto): Promise<AutoScheduleResultDto> {
    this.assertPeriod(dto.from, dto.to);
    for (const template of dto.templates) {
      if (template.startTime === template.endTime)
        throw new BadRequestException(AdminErrorMessage.SHIFT_TIME_INVALID);
    }
    const seatsPerDay = dto.templates.reduce((sum, t) => sum + t.required, 0);
    const days = dayNumber(dto.to) - dayNumber(dto.from) + 1;
    if (seatsPerDay * days > MAX_AUTO_SCHEDULE_SLOTS)
      throw new BadRequestException(AdminErrorMessage.AUTO_TOO_MANY_SLOTS);

    const guards = await this.userRepository.findActiveGuards(dto.guardIds);
    if (guards.length === 0)
      throw new BadRequestException(AdminErrorMessage.AUTO_NO_GUARD);

    const now = vietnamNow().absoluteMinutes;
    const context = await this.repository.findInRange(
      addDays(dto.from, -CONTEXT_DAYS),
      addDays(dto.to, CONTEXT_DAYS),
    );
    const replaced = dto.replaceExisting
      ? this.replaceable(context, dto.from, dto.to, now)
      : [];
    const replacedIds = new Set(replaced.map((s) => s.id));
    const kept = context.filter((s) => !replacedIds.has(s.id));
    const periodKept = kept.filter(
      (s) => s.shiftDate >= dto.from && s.shiftDate <= dto.to,
    );
    const slots = this.buildSlots(dto, periodKept, now);

    const selected = new Set(guards.map((g) => g.id));
    const fixed: RosterFixedShift[] = kept
      .filter((s) => selected.has(s.guardId))
      .map((s) => ({
        ...toRosterShift(s),
        guardId: s.guardId,
        inPeriod: s.shiftDate >= dto.from && s.shiftDate <= dto.to,
      }));

    // Đơn nghỉ đã duyệt áp dụng tự động, dto.leaves chỉ là ngày nghỉ admin thêm riêng cho lần chạy này
    const unavailable = new Map<number, Set<number>>();
    const markUnavailable = (guardId: number, day: number) => {
      const days = unavailable.get(guardId) ?? new Set<number>();
      days.add(day);
      unavailable.set(guardId, days);
    };
    for (const leave of dto.leaves ?? [])
      markUnavailable(leave.guardId, dayNumber(leave.date));
    const approved = await this.leaveRepository.findApprovedInRange(
      dto.from,
      dto.to,
    );
    for (const leave of approved) {
      const lastDay = dayNumber(leave.toDate);
      for (let day = dayNumber(leave.fromDate); day <= lastDay; day++)
        markUnavailable(leave.guardId, day);
    }

    const rules: RosterRules = {
      minRestMinutes: (dto.minRestHours ?? DEFAULT_MIN_REST_HOURS) * 60,
      maxMinutesPerWeek:
        (dto.maxHoursPerWeek ?? DEFAULT_MAX_HOURS_PER_WEEK) * 60,
      maxConsecutiveDays:
        dto.maxConsecutiveDays ?? DEFAULT_MAX_CONSECUTIVE_DAYS,
    };
    const problem: RosterProblem = {
      guards: guards.map((g) => ({
        id: g.id,
        unavailableDays: unavailable.get(g.id) ?? new Set<number>(),
      })),
      slots,
      fixed,
      periodStartDay: dayNumber(dto.from),
      periodEndDay: dayNumber(dto.to),
      rules: dto.fairShare ? fairShareRules(rules) : rules,
    };

    const seed = dto.seed ?? randomInt(0, 2 ** 31 - 1);
    const startedAt = Date.now();
    const solution = await solveRoster(problem, {
      seed,
      chronological: dto.fairShare,
    });
    const durationMs = Date.now() - startedAt;

    const proposals = slots.flatMap((slot, index) => {
      const guardId = solution.assignment[index];
      if (guardId === null) return [];
      return [
        {
          guardId,
          date: slot.date,
          startTime: slot.template.startTime,
          endTime: slot.template.endTime,
          location: slot.template.location?.trim() || null,
          label: slot.template.label.trim(),
        },
      ];
    });

    const loadOf = new Map(solution.load.map((l) => [l.guardId, l]));
    const { baseline, optimized } = solution;
    return {
      from: dto.from,
      to: dto.to,
      proposals,
      kept: periodKept
        .filter((s) => selected.has(s.guardId))
        .map((s) => ({
          guardId: s.guardId,
          date: s.shiftDate,
          startTime: s.startTime,
          endTime: s.endTime,
        })),
      unfilled: this.unfilledOf(slots, solution.assignment),
      guards: guards.map((guard) => {
        const load = loadOf.get(guard.id)!;
        return {
          guard: {
            id: guard.id,
            fullName: guard.fullName ?? null,
            email: guard.email,
          },
          shifts: load.shifts,
          hours: load.minutes / 60,
          targetHours: Math.round(load.targetMinutes / 6) / 10,
          nights: load.nights,
          weekends: load.weekends,
        };
      }),
      totalSlots: slots.length,
      filledSlots: proposals.length,
      replacedCount: replaced.length,
      requiredGuards: this.requiredGuards(
        problem,
        periodKept.filter((s) => selected.has(s.guardId)),
        rules.maxMinutesPerWeek,
      ),
      baseline,
      optimized,
      improvementPercent:
        baseline.cost > 0
          ? Math.max(0, Math.round((1 - optimized.cost / baseline.cost) * 100))
          : 0,
      iterations: solution.iterations,
      durationMs,
      seed,
    };
  }
  // #endregion

  // #region Áp dụng lịch
  // Lịch có thể đã đổi từ lúc xem trước: kiểm lại bảo vệ và trùng giờ với dữ liệu mới nhất
  async apply(
    dto: AutoScheduleApplyDto,
    actor: RequestUser,
  ): Promise<AutoScheduleApplyResultDto> {
    this.assertPeriod(dto.from, dto.to);
    const now = vietnamNow().absoluteMinutes;

    const guardIds = [...new Set(dto.shifts.map((s) => s.guardId))];
    const guards = await this.userRepository.findActiveGuards(guardIds);
    if (guards.length !== guardIds.length)
      throw new BadRequestException(AdminErrorMessage.AUTO_GUARD_INVALID);

    const shifts = dto.shifts.map((item) =>
      Object.assign(new GuardShift(), {
        guardId: item.guardId,
        shiftDate: item.date,
        startTime: item.startTime,
        endTime: item.endTime,
        location: item.location?.trim() || null,
        kind: ShiftKind.REGULAR,
        note: AUTO_SHIFT_NOTE,
        createdBy: actor.userId,
      }),
    );
    for (const shift of shifts) {
      const outside = shift.shiftDate < dto.from || shift.shiftDate > dto.to;
      if (
        outside ||
        shift.startTime === shift.endTime ||
        interval(shift)[0] <= now
      )
        throw new BadRequestException(AdminErrorMessage.AUTO_SHIFT_INVALID);
    }

    // Đơn có thể vừa được duyệt sau lúc xem trước
    const approved = await this.leaveRepository.findApprovedInRange(
      dto.from,
      dto.to,
    );
    const onLeave = shifts.find((shift) =>
      approved.some(
        (leave) =>
          leave.guardId === shift.guardId &&
          shift.shiftDate >= leave.fromDate &&
          shift.shiftDate <= leave.toDate,
      ),
    );
    if (onLeave)
      throw new ConflictException(
        `${AdminErrorMessage.SHIFT_ON_LEAVE} (${onLeave.shiftDate})`,
      );

    const existing = await this.repository.findInRange(
      addDays(dto.from, -1),
      addDays(dto.to, 1),
    );
    const removed = dto.replaceExisting
      ? this.replaceable(existing, dto.from, dto.to, now)
      : [];
    const removedIds = new Set(removed.map((s) => s.id));
    const kept = existing.filter((s) => !removedIds.has(s.id));

    shifts.forEach((shift, index) => {
      const others = [...kept, ...shifts.slice(index + 1)];
      const clash = others.some(
        (other) => other.guardId === shift.guardId && overlaps(shift, other),
      );
      if (clash)
        throw new ConflictException(
          `${AdminErrorMessage.SHIFT_OVERLAP} (${shift.shiftDate})`,
        );
    });

    await this.repository.replaceShifts(removed, shifts);
    void this.audit.log(
      actor,
      `xếp tự động ${shifts.length} ca trực từ ${dto.from} đến ${dto.to}, thay ${removed.length} ca cũ`,
    );
    this.notifyGuards(dto, shifts, removed);
    return { created: shifts.length, removed: removed.length };
  }
  // #endregion

  // #region Hàm phụ
  // Người bị gỡ hết ca cũng phải biết, nên duyệt cả danh sách ca bị thay chứ không chỉ ca mới
  private notifyGuards(
    dto: AutoScheduleApplyDto,
    created: GuardShift[],
    removed: GuardShift[],
  ): void {
    const period = `${formatShiftDate(dto.from)} - ${formatShiftDate(dto.to)}`;
    const guardIds = new Set([...created, ...removed].map((s) => s.guardId));
    for (const guardId of guardIds) {
      const count = created.filter((s) => s.guardId === guardId).length;
      this.notifier.shiftsChanged(
        guardId,
        count > 0
          ? `Bạn được xếp ${count} ca trực trong kỳ ${period}.`
          : `Các ca trực của bạn trong kỳ ${period} đã được gỡ.`,
      );
    }
  }

  private assertPeriod(from: string, to: string): void {
    const days = dayNumber(to) - dayNumber(from) + 1;
    if (
      !Number.isFinite(days) ||
      days < 1 ||
      days > MAX_AUTO_SCHEDULE_DAYS ||
      from < vietnamNow().date
    )
      throw new BadRequestException(AdminErrorMessage.AUTO_RANGE_INVALID);
  }

  // Ca đột xuất do admin chủ động thêm và ca đã bắt đầu đều là sự thật đã xảy ra, không được thay
  private replaceable(
    shifts: GuardShift[],
    from: string,
    to: string,
    now: number,
  ): GuardShift[] {
    return shifts.filter(
      (s) =>
        s.kind === ShiftKind.REGULAR &&
        s.shiftDate >= from &&
        s.shiftDate <= to &&
        interval(s)[0] > now,
    );
  }

  // Ca có sẵn trùng giờ và vị trí đã phủ một suất của mẫu ca, nên chạy lại không xếp chồng thêm người
  private buildSlots(
    dto: AutoSchedulePreviewDto,
    periodKept: GuardShift[],
    now: number,
  ): Slot[] {
    const available = [...periodKept];
    const slots: Slot[] = [];
    const days = dayNumber(dto.to) - dayNumber(dto.from) + 1;
    for (let offset = 0; offset < days; offset++) {
      const date = addDays(dto.from, offset);
      for (const template of dto.templates) {
        const times = {
          shiftDate: date,
          startTime: template.startTime,
          endTime: template.endTime,
        };
        const base = toRosterShift(times);
        if (base.start <= now) continue;
        for (let seat = 0; seat < template.required; seat++) {
          const coveredBy = available.findIndex(
            (s) =>
              s.shiftDate === date &&
              s.startTime === template.startTime &&
              s.endTime === template.endTime &&
              sameLocation(s, template),
          );
          if (coveredBy >= 0) {
            available.splice(coveredBy, 1);
            continue;
          }
          slots.push({ ...base, date, template });
        }
      }
    }
    return slots;
  }

  private unfilledOf(
    slots: Slot[],
    assignment: (number | null)[],
  ): AutoUnfilledShiftDto[] {
    const grouped = new Map<string, AutoUnfilledShiftDto>();
    slots.forEach((slot, index) => {
      if (assignment[index] !== null) return;
      const { template, date } = slot;
      const key = `${date}|${template.startTime}|${template.endTime}|${template.label}`;
      const item = grouped.get(key);
      if (item) item.missing++;
      else
        grouped.set(key, {
          date,
          label: template.label.trim(),
          startTime: template.startTime,
          endTime: template.endTime,
          location: template.location?.trim() || null,
          missing: 1,
        });
    });
    return [...grouped.values()];
  }

  // Cận dưới theo tổng giờ của tuần nặng nhất: ít hơn chắc chắn thiếu, đủ số này chưa chắc phủ hết
  // vì còn vướng giờ nghỉ, nên chỉ dùng để gợi ý khi lịch còn ô trống
  private requiredGuards(
    problem: RosterProblem,
    kept: GuardShift[],
    maxMinutesPerWeek: number,
  ): number {
    const minutesByWeek = new Map<number, number>();
    const shifts = [...problem.slots, ...kept.map(toRosterShift)];
    for (const shift of shifts) {
      const week = weekOfDay(shift.day);
      minutesByWeek.set(
        week,
        (minutesByWeek.get(week) ?? 0) + shift.end - shift.start,
      );
    }
    const heaviest = Math.max(0, ...minutesByWeek.values());
    return Math.ceil(heaviest / maxMinutesPerWeek);
  }
  // #endregion
}
