import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  FindOptionsWhere,
  In,
  LessThanOrEqual,
  MoreThanOrEqual,
  Repository,
} from 'typeorm';
import { GuardLeaveRequest } from './guard-leave.entity';
import { GuardShift } from './guard-shift.entity';
import { GuardLeaveStatus, LEAVE_LIST_LIMIT } from '../util/admin.constants';

export interface LeaveFilter {
  status?: GuardLeaveStatus;
  from?: string;
  to?: string;
  guardId?: number;
}

@Injectable()
export class GuardLeaveRepository {
  constructor(
    @InjectRepository(GuardLeaveRequest)
    private readonly repository: Repository<GuardLeaveRequest>,
  ) {}

  findById(id: string): Promise<GuardLeaveRequest | null> {
    return this.repository.findOne({
      where: { id },
      relations: { guard: true },
    });
  }

  find(filter: LeaveFilter): Promise<GuardLeaveRequest[]> {
    const where: FindOptionsWhere<GuardLeaveRequest> = {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.guardId ? { guardId: filter.guardId } : {}),
      // Hai khoảng giao nhau khi đơn bắt đầu trước cuối kỳ và kết thúc sau đầu kỳ
      ...(filter.to ? { fromDate: LessThanOrEqual(filter.to) } : {}),
      ...(filter.from ? { toDate: MoreThanOrEqual(filter.from) } : {}),
    };
    return this.repository.find({
      where,
      relations: { guard: true },
      order: { createdAt: 'DESC' },
      take: LEAVE_LIST_LIMIT,
    });
  }

  countPending(): Promise<number> {
    return this.repository.count({
      where: { status: GuardLeaveStatus.PENDING },
    });
  }

  findActiveOverlap(
    guardId: number,
    from: string,
    to: string,
  ): Promise<GuardLeaveRequest | null> {
    return this.repository.findOne({
      where: {
        guardId,
        status: In([GuardLeaveStatus.PENDING, GuardLeaveStatus.APPROVED]),
        fromDate: LessThanOrEqual(to),
        toDate: MoreThanOrEqual(from),
      },
    });
  }

  findApprovedInRange(
    from: string,
    to: string,
    guardId?: number,
  ): Promise<GuardLeaveRequest[]> {
    return this.repository.find({
      where: {
        status: GuardLeaveStatus.APPROVED,
        fromDate: LessThanOrEqual(to),
        toDate: MoreThanOrEqual(from),
        ...(guardId ? { guardId } : {}),
      },
    });
  }

  save(leave: GuardLeaveRequest): Promise<GuardLeaveRequest> {
    return this.repository.save(leave);
  }

  // Duyệt đơn và gỡ ca trùng phải cùng thành công: lệch nhau thì bảo vệ vừa nghỉ vừa còn ca trên lịch
  async saveAndRemoveShifts(
    leave: GuardLeaveRequest,
    shifts: GuardShift[],
  ): Promise<void> {
    await this.repository.manager.transaction(async (manager) => {
      await manager.save(GuardLeaveRequest, leave);
      if (shifts.length > 0) await manager.remove(GuardShift, shifts);
    });
  }
}
