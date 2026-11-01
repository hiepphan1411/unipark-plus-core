import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GuardLeaveRequest } from '../data-access/guard-leave.entity';
import { GuardLeaveRepository } from '../data-access/guard-leave.repository';
import { GuardShift } from '../data-access/guard-shift.entity';
import { GuardShiftRepository } from '../data-access/guard-shift.repository';
import {
  CreateGuardLeaveDto,
  GuardLeaveDto,
  GuardLeaveReviewResultDto,
  ListGuardLeavesQueryDto,
  ReviewGuardLeaveDto,
} from '../dto/guard-leave.dto';
import {
  AdminErrorMessage,
  GuardLeaveStatus,
  MAX_LEAVE_DAYS,
} from '../util/admin.constants';
import {
  dayNumber,
  formatShiftDate,
  interval,
  vietnamNow,
} from '../util/shift-time.util';
import { AdminAuditService } from './admin-audit.service';
import { GuardShiftNotifier } from './guard-shift-notifier.service';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

function toLeaveDto(
  leave: GuardLeaveRequest,
  conflictingShifts = 0,
): GuardLeaveDto {
  return {
    id: leave.id,
    guard: {
      id: leave.guardId,
      fullName: leave.guard?.fullName ?? null,
      email: leave.guard?.email ?? '',
    },
    fromDate: leave.fromDate,
    toDate: leave.toDate,
    reason: leave.reason,
    status: leave.status,
    reviewNote: leave.reviewNote,
    reviewedAt: leave.reviewedAt?.toISOString() ?? null,
    createdAt: leave.createdAt.toISOString(),
    conflictingShifts,
  };
}

// Máy trạng thái của đơn: chỉ đơn chờ mới được duyệt/từ chối, chỉ đơn đã duyệt mới được thu hồi
const REVIEW_FROM: Record<string, GuardLeaveStatus> = {
  [GuardLeaveStatus.APPROVED]: GuardLeaveStatus.PENDING,
  [GuardLeaveStatus.REJECTED]: GuardLeaveStatus.PENDING,
  [GuardLeaveStatus.CANCELLED]: GuardLeaveStatus.APPROVED,
};

@Injectable()
export class GuardLeaveService {
  constructor(
    private readonly repository: GuardLeaveRepository,
    private readonly shiftRepository: GuardShiftRepository,
    private readonly notifier: GuardShiftNotifier,
    private readonly audit: AdminAuditService,
  ) {}

  async listMine(guardId: number): Promise<GuardLeaveDto[]> {
    const leaves = await this.repository.find({ guardId });
    return leaves.map((leave) => toLeaveDto(leave));
  }

  async create(
    guardId: number,
    dto: CreateGuardLeaveDto,
  ): Promise<GuardLeaveDto> {
    const days = dayNumber(dto.toDate) - dayNumber(dto.fromDate) + 1;
    if (
      !Number.isFinite(days) ||
      days < 1 ||
      days > MAX_LEAVE_DAYS ||
      dto.fromDate < vietnamNow().date
    )
      throw new BadRequestException(AdminErrorMessage.LEAVE_RANGE_INVALID);

    const overlap = await this.repository.findActiveOverlap(
      guardId,
      dto.fromDate,
      dto.toDate,
    );
    if (overlap) throw new ConflictException(AdminErrorMessage.LEAVE_OVERLAP);

    const saved = await this.repository.save(
      Object.assign(new GuardLeaveRequest(), {
        guardId,
        fromDate: dto.fromDate,
        toDate: dto.toDate,
        reason: dto.reason.trim(),
        status: GuardLeaveStatus.PENDING,
      }),
    );
    const leave = (await this.repository.findById(saved.id))!;
    this.notifier.leaveRequested(
      leave,
      leave.guard?.fullName ?? leave.guard?.email ?? `Bảo vệ #${guardId}`,
    );
    return toLeaveDto(leave);
  }

  async cancelMine(guardId: number, id: string): Promise<GuardLeaveDto> {
    const leave = await this.requireLeave(id);
    // Trả 404 thay vì 403 để không hé lộ đơn của người khác có tồn tại
    if (leave.guardId !== guardId)
      throw new NotFoundException(AdminErrorMessage.LEAVE_NOT_FOUND);
    if (leave.status !== GuardLeaveStatus.PENDING)
      throw new ConflictException(AdminErrorMessage.LEAVE_NOT_PENDING);
    leave.status = GuardLeaveStatus.CANCELLED;
    return toLeaveDto(await this.repository.save(leave));
  }

  async list(query: ListGuardLeavesQueryDto): Promise<GuardLeaveDto[]> {
    const leaves = await this.repository.find(query);
    const pending = leaves.filter(
      (leave) => leave.status === GuardLeaveStatus.PENDING,
    );
    if (pending.length === 0) return leaves.map((leave) => toLeaveDto(leave));

    const from = pending.map((l) => l.fromDate).sort()[0];
    const to = pending.map((l) => l.toDate).sort()[pending.length - 1];
    const shifts = await this.shiftRepository.findInRange(from, to);
    const now = vietnamNow().absoluteMinutes;
    return leaves.map((leave) =>
      toLeaveDto(
        leave,
        leave.status === GuardLeaveStatus.PENDING
          ? this.conflictsOf(leave, shifts, now).length
          : 0,
      ),
    );
  }

  async pendingCount(): Promise<{ count: number }> {
    return { count: await this.repository.countPending() };
  }

  async review(
    id: string,
    dto: ReviewGuardLeaveDto,
    actor: RequestUser,
  ): Promise<GuardLeaveReviewResultDto> {
    const leave = await this.requireLeave(id);
    if (leave.status !== REVIEW_FROM[dto.status])
      throw new ConflictException(AdminErrorMessage.LEAVE_ALREADY_REVIEWED);

    leave.status = dto.status;
    leave.reviewedBy = actor.userId;
    leave.reviewedAt = new Date();
    leave.reviewNote = dto.note?.trim() || null;

    // Ca đã bắt đầu là việc đã xảy ra nên giữ lại, chỉ gỡ ca sắp tới rồi để admin xếp người thay
    const removed =
      dto.status === GuardLeaveStatus.APPROVED
        ? this.conflictsOf(
            leave,
            await this.shiftRepository.findInRange(
              leave.fromDate,
              leave.toDate,
              leave.guardId,
            ),
            vietnamNow().absoluteMinutes,
          )
        : [];
    await this.repository.saveAndRemoveShifts(leave, removed);

    void this.audit.log(
      actor,
      `${dto.status} đơn nghỉ ${leave.id} của bảo vệ #${leave.guardId} (${formatShiftDate(leave.fromDate)} - ${formatShiftDate(leave.toDate)}), gỡ ${removed.length} ca`,
    );
    this.notifier.leaveReviewed(leave, removed.length);
    return { leave: toLeaveDto(leave), removedShifts: removed.length };
  }

  private conflictsOf(
    leave: GuardLeaveRequest,
    shifts: GuardShift[],
    now: number,
  ): GuardShift[] {
    return shifts.filter(
      (shift) =>
        shift.guardId === leave.guardId &&
        shift.shiftDate >= leave.fromDate &&
        shift.shiftDate <= leave.toDate &&
        interval(shift)[0] > now,
    );
  }

  private async requireLeave(id: string): Promise<GuardLeaveRequest> {
    const leave = await this.repository.findById(id);
    if (!leave) throw new NotFoundException(AdminErrorMessage.LEAVE_NOT_FOUND);
    return leave;
  }
}
