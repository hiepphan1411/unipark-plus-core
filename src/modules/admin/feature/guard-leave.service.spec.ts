import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { GuardLeaveService } from './guard-leave.service';
import { AdminAuditService } from './admin-audit.service';
import { GuardShiftNotifier } from './guard-shift-notifier.service';
import { GuardLeaveRequest } from '../data-access/guard-leave.entity';
import { GuardLeaveRepository } from '../data-access/guard-leave.repository';
import { GuardShift } from '../data-access/guard-shift.entity';
import { GuardShiftRepository } from '../data-access/guard-shift.repository';
import { User } from '../../auth/data-access/user.entity';
import { UserRole } from '../../auth/util/auth.constants';
import { GuardLeaveStatus, ShiftKind } from '../util/admin.constants';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

const admin: RequestUser = { userId: 1, role: UserRole.ADMIN, tokenVersion: 0 };
const NOW = new Date('2026-11-02T12:00:00+07:00');

const leaveOf = (overrides: Partial<GuardLeaveRequest> = {}) =>
  Object.assign(new GuardLeaveRequest(), {
    id: 'l1',
    guardId: 14,
    fromDate: '2026-11-02',
    toDate: '2026-11-03',
    reason: 'Việc gia đình',
    status: GuardLeaveStatus.PENDING,
    reviewNote: null,
    reviewedAt: null,
    createdAt: new Date(),
    guard: Object.assign(new User(), { id: 14, fullName: 'Bảo vệ A' }),
    ...overrides,
  });

const shiftOf = (shiftDate: string, startTime: string, guardId = 14) =>
  Object.assign(new GuardShift(), {
    id: `${guardId}-${shiftDate}-${startTime}`,
    guardId,
    shiftDate,
    startTime,
    endTime: '22:00',
    kind: ShiftKind.REGULAR,
  });

describe('GuardLeaveService', () => {
  let current: GuardLeaveRequest | null;
  let shifts: GuardShift[];
  let overlap: GuardLeaveRequest | null;
  let saveAndRemoveShifts: jest.Mock;
  let notifier: { leaveRequested: jest.Mock; leaveReviewed: jest.Mock };
  let service: GuardLeaveService;

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    current = leaveOf();
    shifts = [];
    overlap = null;
    saveAndRemoveShifts = jest.fn().mockResolvedValue(undefined);
    notifier = { leaveRequested: jest.fn(), leaveReviewed: jest.fn() };
    service = new GuardLeaveService(
      {
        findById: jest.fn(() => Promise.resolve(current)),
        findActiveOverlap: jest.fn(() => Promise.resolve(overlap)),
        find: jest.fn(() => Promise.resolve(current ? [current] : [])),
        save: jest.fn((leave: GuardLeaveRequest) =>
          Promise.resolve(Object.assign(leave, { id: leave.id ?? 'l1' })),
        ),
        saveAndRemoveShifts,
      } as unknown as GuardLeaveRepository,
      {
        findInRange: jest.fn(() => Promise.resolve(shifts)),
      } as unknown as GuardShiftRepository,
      notifier as unknown as GuardShiftNotifier,
      {
        log: jest.fn().mockResolvedValue(undefined),
      } as unknown as AdminAuditService,
    );
  });

  afterEach(() => jest.useRealTimers());

  const request = (fromDate: string, toDate: string) =>
    service.create(14, { fromDate, toDate, reason: ' Việc gia đình ' });

  it('gửi đơn hợp lệ thì ở trạng thái chờ và báo cho admin', async () => {
    const result = await request('2026-11-04', '2026-11-05');
    expect(result.status).toBe(GuardLeaveStatus.PENDING);
    expect(notifier.leaveRequested).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['ngày trong quá khứ', '2026-11-01', '2026-11-02'],
    ['đến ngày trước từ ngày', '2026-11-05', '2026-11-04'],
    ['dài hơn 14 ngày', '2026-11-04', '2026-11-18'],
  ])('từ chối đơn %s', async (_label, from, to) => {
    await expect(request(from, to)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('từ chối đơn trùng đơn đang chờ hoặc đã duyệt', async () => {
    overlap = leaveOf();
    await expect(request('2026-11-04', '2026-11-05')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('bảo vệ chỉ hủy được đơn của mình và đơn còn chờ', async () => {
    await expect(service.cancelMine(99, 'l1')).rejects.toBeInstanceOf(
      NotFoundException,
    );

    current = leaveOf({ status: GuardLeaveStatus.APPROVED });
    await expect(service.cancelMine(14, 'l1')).rejects.toBeInstanceOf(
      ConflictException,
    );

    current = leaveOf();
    await expect(service.cancelMine(14, 'l1')).resolves.toMatchObject({
      status: GuardLeaveStatus.CANCELLED,
    });
  });

  it('danh sách cho admin kèm số ca chưa bắt đầu sẽ bị gỡ', async () => {
    shifts = [
      shiftOf('2026-11-02', '06:00'), // đã bắt đầu lúc 12:00
      shiftOf('2026-11-02', '14:00'),
      shiftOf('2026-11-03', '14:00'),
      shiftOf('2026-11-03', '14:00', 20), // ca của người khác
    ];
    const [leave] = await service.list({});
    expect(leave.conflictingShifts).toBe(2);
  });

  it('duyệt đơn gỡ ca chưa bắt đầu trong cùng giao dịch, giữ ca đã bắt đầu', async () => {
    const started = shiftOf('2026-11-02', '06:00');
    const upcoming = shiftOf('2026-11-03', '14:00');
    shifts = [started, upcoming];

    const result = await service.review(
      'l1',
      { status: GuardLeaveStatus.APPROVED },
      admin,
    );

    expect(result.removedShifts).toBe(1);
    expect(saveAndRemoveShifts).toHaveBeenCalledWith(
      expect.objectContaining({
        status: GuardLeaveStatus.APPROVED,
        reviewedBy: admin.userId,
      }),
      [upcoming],
    );
    expect(notifier.leaveReviewed).toHaveBeenCalledWith(expect.anything(), 1);
  });

  it('từ chối đơn không đụng tới ca nào', async () => {
    shifts = [shiftOf('2026-11-03', '14:00')];
    await service.review(
      'l1',
      { status: GuardLeaveStatus.REJECTED, note: 'Thiếu người' },
      admin,
    );
    expect(saveAndRemoveShifts).toHaveBeenCalledWith(
      expect.objectContaining({ reviewNote: 'Thiếu người' }),
      [],
    );
  });

  it('đơn đã xử lý không duyệt lại được', async () => {
    current = leaveOf({ status: GuardLeaveStatus.REJECTED });
    await expect(
      service.review('l1', { status: GuardLeaveStatus.APPROVED }, admin),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(saveAndRemoveShifts).not.toHaveBeenCalled();
  });

  it('chỉ đơn đã duyệt mới thu hồi được', async () => {
    await expect(
      service.review('l1', { status: GuardLeaveStatus.CANCELLED }, admin),
    ).rejects.toBeInstanceOf(ConflictException);

    current = leaveOf({ status: GuardLeaveStatus.APPROVED });
    const result = await service.review(
      'l1',
      { status: GuardLeaveStatus.CANCELLED },
      admin,
    );
    expect(result.leave.status).toBe(GuardLeaveStatus.CANCELLED);
  });
});
