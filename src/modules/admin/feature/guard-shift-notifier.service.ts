import { Injectable, Logger } from '@nestjs/common';
import { UserRole } from '../../auth/util/auth.constants';
import { NotificationService } from '../../notification/feature/notification.service';
import { NotificationType } from '../../notification/util/notification.constants';
import { GuardLeaveRequest } from '../data-access/guard-leave.entity';
import { GuardLeaveStatus } from '../util/admin.constants';
import { formatShiftDate } from '../util/shift-time.util';

const REVIEW_TITLE: Partial<Record<GuardLeaveStatus, string>> = {
  [GuardLeaveStatus.APPROVED]: 'Đơn xin nghỉ đã được duyệt',
  [GuardLeaveStatus.REJECTED]: 'Đơn xin nghỉ bị từ chối',
  [GuardLeaveStatus.CANCELLED]: 'Đơn xin nghỉ đã bị thu hồi',
};

function leavePeriod(leave: GuardLeaveRequest): string {
  const from = formatShiftDate(leave.fromDate);
  return leave.fromDate === leave.toDate
    ? from
    : `${from} - ${formatShiftDate(leave.toDate)}`;
}

// Thông báo là phụ so với nghiệp vụ: lịch đã lưu thì không được báo lỗi cho admin chỉ vì gửi tin hỏng
@Injectable()
export class GuardShiftNotifier {
  private readonly logger = new Logger(GuardShiftNotifier.name);

  constructor(private readonly notifications: NotificationService) {}

  shiftsChanged(guardId: number, body: string): void {
    void this.notifications.send({
      userId: guardId,
      type: NotificationType.GUARD_SHIFT_UPDATED,
      title: 'Lịch trực của bạn có thay đổi',
      body,
    });
  }

  leaveRequested(leave: GuardLeaveRequest, guardName: string): void {
    this.notifications
      .sendToRole({
        role: UserRole.ADMIN,
        type: NotificationType.GUARD_LEAVE_REQUESTED,
        title: 'Đơn xin nghỉ mới',
        body: `${guardName} xin nghỉ ${leavePeriod(leave)}`,
        data: { leaveId: leave.id },
      })
      .catch((error: unknown) =>
        this.logger.warn(`Không gửi được thông báo đơn nghỉ: ${String(error)}`),
      );
  }

  leaveReviewed(leave: GuardLeaveRequest, removedShifts: number): void {
    const removed =
      removedShifts > 0
        ? ` Đã gỡ ${removedShifts} ca trực trùng ngày nghỉ.`
        : '';
    const note = leave.reviewNote ? ` Ghi chú: ${leave.reviewNote}` : '';
    void this.notifications.send({
      userId: leave.guardId,
      type: NotificationType.GUARD_LEAVE_REVIEWED,
      title: REVIEW_TITLE[leave.status] ?? 'Đơn xin nghỉ đã được xử lý',
      body: `Đơn nghỉ ${leavePeriod(leave)}.${removed}${note}`,
      data: { leaveId: leave.id, status: leave.status },
    });
  }
}
