import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { ADMIN_POLICY } from '../util/admin-parameters.policy';
import { GuardShiftRepository } from '../data-access/guard-shift.repository';
import { GuardShift } from '../data-access/guard-shift.entity';
import { GuardLeaveRepository } from '../data-access/guard-leave.repository';
import { AdminUserRepository } from '../data-access/admin-user.repository';
import {
  CreateShiftDto,
  GuardShiftStatusDto,
  ListShiftsQueryDto,
  MoveShiftsDto,
  ShiftDto,
  UpdateShiftDto,
} from '../dto/admin-shifts.dto';
import {
  AdminErrorMessage,
  NEXT_SHIFT_LOOKAHEAD_DAYS,
  ON_DUTY_LEAD_MINUTES,
} from '../util/admin.constants';
import {
  addDays,
  dayNumber,
  formatShiftDate,
  interval,
  minutes,
  overlaps,
  vietnamNow,
} from '../util/shift-time.util';
import { AdminAuditService } from './admin-audit.service';
import { GuardShiftNotifier } from './guard-shift-notifier.service';
import { UserRole } from '../../auth/util/auth.constants';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

function toShiftDto(shift: GuardShift): ShiftDto {
  return {
    id: shift.id,
    guard: {
      id: shift.guardId,
      fullName: shift.guard?.fullName ?? null,
      email: shift.guard?.email ?? '',
    },
    date: shift.shiftDate,
    startTime: shift.startTime,
    endTime: shift.endTime,
    overnight: minutes(shift.endTime) <= minutes(shift.startTime),
    location: shift.location,
    kind: shift.kind,
    note: shift.note,
  };
}

@Injectable()
export class AdminShiftsService {
  constructor(
    private readonly repository: GuardShiftRepository,
    private readonly userRepository: AdminUserRepository,
    private readonly audit: AdminAuditService,
    private readonly leaveRepository: GuardLeaveRepository,
    private readonly notifier: GuardShiftNotifier,
    private readonly parameters: SystemParametersService,
  ) {}

  // #region Xem ca trực
  async list(query: ListShiftsQueryDto): Promise<ShiftDto[]> {
    const policy = await this.parameters.readPolicy(ADMIN_POLICY);
    if (
      dayNumber(query.to) < dayNumber(query.from) ||
      dayNumber(query.to) - dayNumber(query.from) > policy.maxShiftQueryDays
    ) {
      throw new BadRequestException(AdminErrorMessage.RANGE_INVALID);
    }
    const shifts = await this.repository.findInRange(
      query.from,
      query.to,
      query.guardId,
    );
    return shifts.map(toShiftDto);
  }

  // Lấy từ hôm qua vì ca đêm hôm qua có thể chưa kết thúc. Đến sớm trước giờ vào ca vẫn tính là
  // đang trực, nếu không bảo vệ đăng nhập chuẩn bị nhận ca sẽ bị báo nhầm là không có ca
  async statusOf(guardId: number): Promise<GuardShiftStatusDto> {
    const now = vietnamNow();
    const shifts = await this.repository.findInRange(
      addDays(now.date, -1),
      addDays(now.date, NEXT_SHIFT_LOOKAHEAD_DAYS),
      guardId,
    );
    const current = shifts.find((shift) => {
      const [start, end] = interval(shift);
      return (
        now.absoluteMinutes >= start - ON_DUTY_LEAD_MINUTES &&
        now.absoluteMinutes < end
      );
    });
    const next = shifts.find(
      (shift) => shift !== current && interval(shift)[0] > now.absoluteMinutes,
    );
    return {
      onDuty: current !== undefined,
      current: current ? toShiftDto(current) : null,
      next: next ? toShiftDto(next) : null,
    };
  }
  // #endregion

  // #region Thêm, sửa, kéo thả, xoá ca
  async create(dto: CreateShiftDto, actor: RequestUser): Promise<ShiftDto[]> {
    await this.requireGuard(dto.guardId);
    if (dto.startTime === dto.endTime)
      throw new BadRequestException(AdminErrorMessage.SHIFT_TIME_INVALID);

    const policy = await this.parameters.readPolicy(ADMIN_POLICY);
    const dates = [dto.date];
    if (dto.repeatWeeklyUntil) {
      const weeks = Math.floor(
        (dayNumber(dto.repeatWeeklyUntil) - dayNumber(dto.date)) / 7,
      );
      if (weeks < 0 || weeks > policy.maxShiftRepeatWeeks)
        throw new BadRequestException(AdminErrorMessage.RANGE_INVALID);
      for (let week = 1; week <= weeks; week++)
        dates.push(addDays(dto.date, week * 7));
    }

    const shifts = dates.map((shiftDate) =>
      Object.assign(new GuardShift(), {
        guardId: dto.guardId,
        shiftDate,
        startTime: dto.startTime,
        endTime: dto.endTime,
        location: dto.location?.trim() || null,
        kind: dto.kind,
        note: dto.note?.trim() || null,
        createdBy: actor.userId,
      }),
    );
    await this.assertNotOnLeave(dto.guardId, shifts);
    await this.assertNoOverlap(dto.guardId, shifts);
    const saved = await this.repository.saveMany(shifts);
    void this.audit.log(
      actor,
      `xếp ${saved.length} ca trực cho bảo vệ #${dto.guardId} từ ${dto.date}`,
    );
    this.notifier.shiftsChanged(
      dto.guardId,
      `Bạn được xếp ${saved.length} ca trực từ ${formatShiftDate(dto.date)}.`,
    );
    const withGuard = await this.repository.findInRange(
      dates[0],
      dates[dates.length - 1],
      dto.guardId,
    );
    const ids = new Set(saved.map((s) => s.id));
    return withGuard.filter((s) => ids.has(s.id)).map(toShiftDto);
  }

  async update(
    id: string,
    dto: UpdateShiftDto,
    actor: RequestUser,
  ): Promise<ShiftDto> {
    const shift = await this.requireShift(id);
    const previousGuardId = shift.guardId;
    const previousDate = shift.shiftDate;
    if (dto.guardId !== undefined && dto.guardId !== shift.guardId) {
      await this.requireGuard(dto.guardId);
      shift.guardId = dto.guardId;
    }
    if (dto.date !== undefined) shift.shiftDate = dto.date;
    if (dto.startTime !== undefined) shift.startTime = dto.startTime;
    if (dto.endTime !== undefined) shift.endTime = dto.endTime;
    if (dto.location !== undefined)
      shift.location = dto.location.trim() || null;
    if (dto.kind !== undefined) shift.kind = dto.kind;
    if (dto.note !== undefined) shift.note = dto.note.trim() || null;
    if (shift.startTime === shift.endTime)
      throw new BadRequestException(AdminErrorMessage.SHIFT_TIME_INVALID);
    await this.assertNotOnLeave(shift.guardId, [shift]);
    await this.assertNoOverlap(shift.guardId, [shift], shift.id);
    await this.repository.saveMany([shift]);
    void this.audit.log(
      actor,
      `sửa ca trực ${id} (bảo vệ #${shift.guardId}, ${shift.shiftDate})`,
    );
    this.notifier.shiftsChanged(
      shift.guardId,
      `Ca trực ngày ${formatShiftDate(shift.shiftDate)} đã được cập nhật: ${shift.startTime}-${shift.endTime}.`,
    );
    if (previousGuardId !== shift.guardId)
      this.notifier.shiftsChanged(
        previousGuardId,
        `Bạn không còn ca trực ngày ${formatShiftDate(previousDate)}.`,
      );
    return toShiftDto((await this.repository.findById(id))!);
  }

  // Xét trạng thái cuối của cả lần lưu chứ không từng bước, nếu không hai bảo vệ đổi ca cho nhau
  // sẽ bị báo trùng giờ ở bước giữa. Ca đã bắt đầu là sự thật đã xảy ra nên không kéo đi được
  async move(dto: MoveShiftsDto, actor: RequestUser): Promise<ShiftDto[]> {
    const ids = dto.moves.map((move) => move.id);
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException(AdminErrorMessage.SHIFT_MOVE_DUPLICATE);

    const shifts = await this.repository.findByIds(ids);
    if (shifts.length !== ids.length)
      throw new NotFoundException(AdminErrorMessage.SHIFT_NOT_FOUND);

    const guardIds = [...new Set(dto.moves.map((move) => move.guardId))];
    const guards = await this.userRepository.findActiveGuards(guardIds);
    if (guards.length !== guardIds.length)
      throw new BadRequestException(AdminErrorMessage.SHIFT_NOT_GUARD);

    const now = vietnamNow().absoluteMinutes;
    const originals = new Map(shifts.map((shift) => [shift.id, shift]));
    const moved = dto.moves.map((move) => {
      const before = originals.get(move.id)!;
      const after = Object.assign(new GuardShift(), before, {
        guardId: move.guardId,
        shiftDate: move.date,
      });
      if (interval(before)[0] <= now || interval(after)[0] <= now)
        throw new BadRequestException(AdminErrorMessage.SHIFT_MOVE_STARTED);
      return { before, after };
    });

    const targets = moved.map(({ after }) => after);
    const dates = targets.map((shift) => shift.shiftDate).sort();
    const first = dates[0];
    const last = dates[dates.length - 1];
    const leaves = await this.leaveRepository.findApprovedInRange(first, last);
    const onLeave = targets.find((shift) =>
      leaves.some(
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

    const movedIds = new Set(ids);
    const others = (
      await this.repository.findInRange(addDays(first, -1), addDays(last, 1))
    ).filter((shift) => !movedIds.has(shift.id));
    targets.forEach((shift, index) => {
      const clash = [...others, ...targets.slice(index + 1)].some(
        (other) => other.guardId === shift.guardId && overlaps(shift, other),
      );
      if (clash)
        throw new ConflictException(
          `${AdminErrorMessage.SHIFT_OVERLAP} (${shift.shiftDate})`,
        );
    });

    await this.repository.moveShifts(dto.moves);
    void this.audit.log(actor, `đổi lịch ${moved.length} ca trực bằng kéo thả`);
    this.notifyMoved(moved);
    return (await this.repository.findByIds(ids)).map(toShiftDto);
  }

  async remove(id: string, actor: RequestUser): Promise<{ status: string }> {
    const shift = await this.requireShift(id);
    await this.repository.remove(shift);
    void this.audit.log(
      actor,
      `xóa ca trực ${shift.shiftDate} ${shift.startTime}-${shift.endTime} của bảo vệ #${shift.guardId}`,
    );
    this.notifier.shiftsChanged(
      shift.guardId,
      `Ca trực ${shift.startTime}-${shift.endTime} ngày ${formatShiftDate(shift.shiftDate)} đã bị gỡ.`,
    );
    return { status: 'deleted' };
  }
  // #endregion

  // #region Thông báo
  // Gộp theo người để đổi nhiều ca chỉ tốn một thông báo, người bị chuyển ca đi cũng phải biết
  private notifyMoved(
    moved: { before: GuardShift; after: GuardShift }[],
  ): void {
    const received = new Map<number, string[]>();
    const lost = new Map<number, number>();
    for (const { before, after } of moved) {
      received.set(after.guardId, [
        ...(received.get(after.guardId) ?? []),
        after.shiftDate,
      ]);
      if (before.guardId !== after.guardId)
        lost.set(before.guardId, (lost.get(before.guardId) ?? 0) + 1);
    }
    for (const guardId of new Set([...received.keys(), ...lost.keys()])) {
      const dates = (received.get(guardId) ?? []).sort();
      const parts: string[] = [];
      if (dates.length > 0)
        parts.push(
          `Bạn có ${dates.length} ca trực được xếp lại, sớm nhất ngày ${formatShiftDate(dates[0])}.`,
        );
      const lostCount = lost.get(guardId);
      if (lostCount)
        parts.push(`${lostCount} ca của bạn đã chuyển cho người khác.`);
      this.notifier.shiftsChanged(guardId, parts.join(' '));
    }
  }
  // #endregion

  // #region Kiểm tra hợp lệ
  private async assertNotOnLeave(
    guardId: number,
    candidates: GuardShift[],
  ): Promise<void> {
    const dates = candidates.map((c) => c.shiftDate).sort();
    const leaves = await this.leaveRepository.findApprovedInRange(
      dates[0],
      dates[dates.length - 1],
      guardId,
    );
    const onLeave = dates.find((date) =>
      leaves.some((l) => date >= l.fromDate && date <= l.toDate),
    );
    if (onLeave)
      throw new ConflictException(
        `${AdminErrorMessage.SHIFT_ON_LEAVE} (${onLeave})`,
      );
  }

  // So với mọi ca của cùng bảo vệ trong khoảng ±1 ngày (ca qua đêm lấn sang ngày kế)
  private async assertNoOverlap(
    guardId: number,
    candidates: GuardShift[],
    excludeId?: string,
  ): Promise<void> {
    const dates = candidates.map((c) => c.shiftDate).sort();
    const existing = (
      await this.repository.findInRange(
        addDays(dates[0], -1),
        addDays(dates[dates.length - 1], 1),
        guardId,
      )
    ).filter((s) => s.id !== excludeId);
    const all = [...existing, ...candidates];
    for (const candidate of candidates) {
      const clash = all.some(
        (other) => other !== candidate && overlaps(candidate, other),
      );
      if (clash)
        throw new ConflictException(
          `${AdminErrorMessage.SHIFT_OVERLAP} (${candidate.shiftDate})`,
        );
    }
  }

  private async requireGuard(guardId: number): Promise<void> {
    const user = await this.userRepository.findById(guardId);
    if (!user) throw new NotFoundException(AdminErrorMessage.USER_NOT_FOUND);
    if (user.role !== UserRole.SECURITY)
      throw new BadRequestException(AdminErrorMessage.SHIFT_NOT_GUARD);
  }

  private async requireShift(id: string): Promise<GuardShift> {
    const shift = await this.repository.findById(id);
    if (!shift) throw new NotFoundException(AdminErrorMessage.SHIFT_NOT_FOUND);
    return shift;
  }
  // #endregion
}
