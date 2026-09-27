import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GuardShiftRepository } from '../data-access/guard-shift.repository';
import { GuardShift } from '../data-access/guard-shift.entity';
import { AdminUserRepository } from '../data-access/admin-user.repository';
import {
  CreateShiftDto,
  ListShiftsQueryDto,
  ShiftDto,
  UpdateShiftDto,
} from '../dto/admin-shifts.dto';
import {
  AdminErrorMessage,
  MAX_SHIFT_REPEAT_WEEKS,
} from '../util/admin.constants';
import { AdminAuditService } from './admin-audit.service';
import { UserRole } from '../../auth/util/auth.constants';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

const DAY_MS = 86_400_000;
const MINUTES_PER_DAY = 1440;

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / DAY_MS;
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

function minutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

// Khoảng phút tuyệt đối của ca - ca qua đêm kéo sang ngày sau nên so trùng được với ca hôm sau
function interval(shift: {
  shiftDate: string;
  startTime: string;
  endTime: string;
}): [number, number] {
  const base = dayNumber(shift.shiftDate) * MINUTES_PER_DAY;
  const start = minutes(shift.startTime);
  let end = minutes(shift.endTime);
  if (end <= start) end += MINUTES_PER_DAY;
  return [base + start, base + end];
}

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
  ) {}

  async list(query: ListShiftsQueryDto): Promise<ShiftDto[]> {
    if (
      dayNumber(query.to) < dayNumber(query.from) ||
      dayNumber(query.to) - dayNumber(query.from) > 62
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

  async create(dto: CreateShiftDto, actor: RequestUser): Promise<ShiftDto[]> {
    await this.requireGuard(dto.guardId);
    if (dto.startTime === dto.endTime)
      throw new BadRequestException(AdminErrorMessage.SHIFT_TIME_INVALID);

    const dates = [dto.date];
    if (dto.repeatWeeklyUntil) {
      const weeks = Math.floor(
        (dayNumber(dto.repeatWeeklyUntil) - dayNumber(dto.date)) / 7,
      );
      if (weeks < 0 || weeks > MAX_SHIFT_REPEAT_WEEKS)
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
    await this.assertNoOverlap(dto.guardId, shifts);
    const saved = await this.repository.saveMany(shifts);
    void this.audit.log(
      actor,
      `xếp ${saved.length} ca trực cho bảo vệ #${dto.guardId} từ ${dto.date}`,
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
    await this.assertNoOverlap(shift.guardId, [shift], shift.id);
    await this.repository.saveMany([shift]);
    void this.audit.log(
      actor,
      `sửa ca trực ${id} (bảo vệ #${shift.guardId}, ${shift.shiftDate})`,
    );
    return toShiftDto((await this.repository.findById(id))!);
  }

  async remove(id: string, actor: RequestUser): Promise<{ status: string }> {
    const shift = await this.requireShift(id);
    await this.repository.remove(shift);
    void this.audit.log(
      actor,
      `xóa ca trực ${shift.shiftDate} ${shift.startTime}-${shift.endTime} của bảo vệ #${shift.guardId}`,
    );
    return { status: 'deleted' };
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
      const [start, end] = interval(candidate);
      const clash = all.some((other) => {
        if (other === candidate) return false;
        const [oStart, oEnd] = interval(other);
        return start < oEnd && oStart < end;
      });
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
}
