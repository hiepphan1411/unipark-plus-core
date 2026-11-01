import { BadRequestException, ConflictException } from '@nestjs/common';
import { AdminShiftSchedulerService } from './admin-shift-scheduler.service';
import { AdminAuditService } from './admin-audit.service';
import { AdminUserRepository } from '../data-access/admin-user.repository';
import { GuardLeaveRequest } from '../data-access/guard-leave.entity';
import { GuardLeaveRepository } from '../data-access/guard-leave.repository';
import { GuardShift } from '../data-access/guard-shift.entity';
import { GuardShiftRepository } from '../data-access/guard-shift.repository';
import { AutoSchedulePreviewDto } from '../dto/admin-shift-scheduler.dto';
import { GuardShiftNotifier } from './guard-shift-notifier.service';
import { User } from '../../auth/data-access/user.entity';
import { UserRole } from '../../auth/util/auth.constants';
import { ShiftKind } from '../util/admin.constants';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

const admin: RequestUser = { userId: 1, role: UserRole.ADMIN, tokenVersion: 0 };
// 02/11/2026 là Thứ Hai, kỳ thử luôn sau mốc giờ giả
const NOW = new Date('2026-10-31T12:00:00+07:00');

const guard = (id: number) =>
  Object.assign(new User(), {
    id,
    fullName: `Bảo vệ ${id}`,
    email: `bv${id}@unipark.vn`,
    role: UserRole.SECURITY,
  });

function stored(
  guardId: number,
  shiftDate: string,
  startTime: string,
  endTime: string,
  kind = ShiftKind.REGULAR,
): GuardShift {
  return Object.assign(new GuardShift(), {
    id: `${guardId}-${shiftDate}-${startTime}`,
    guardId,
    shiftDate,
    startTime,
    endTime,
    kind,
    location: null,
  });
}

const TEMPLATES = [
  { label: 'Sáng', startTime: '06:00', endTime: '14:00', required: 1 },
  { label: 'Chiều', startTime: '14:00', endTime: '22:00', required: 1 },
  { label: 'Đêm', startTime: '22:00', endTime: '06:00', required: 1 },
];

const WEEK: AutoSchedulePreviewDto = {
  from: '2026-11-02',
  to: '2026-11-08',
  templates: TEMPLATES,
  seed: 1,
};

describe('AdminShiftSchedulerService', () => {
  let shifts: GuardShift[];
  let replaceShifts: jest.Mock;
  let findActiveGuards: jest.Mock;
  let approvedLeaves: Partial<GuardLeaveRequest>[];
  let shiftsChanged: jest.Mock;
  let service: AdminShiftSchedulerService;

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW, doNotFake: ['setImmediate'] });
    shifts = [];
    approvedLeaves = [];
    shiftsChanged = jest.fn();
    replaceShifts = jest.fn().mockResolvedValue(undefined);
    findActiveGuards = jest.fn((ids?: number[]) =>
      Promise.resolve(
        [1, 2, 3, 4]
          .filter((id) => !ids?.length || ids.includes(id))
          .map(guard),
      ),
    );
    service = new AdminShiftSchedulerService(
      {
        findInRange: jest.fn((from: string, to: string) =>
          Promise.resolve(
            shifts.filter((s) => s.shiftDate >= from && s.shiftDate <= to),
          ),
        ),
        replaceShifts,
      } as unknown as GuardShiftRepository,
      { findActiveGuards } as unknown as AdminUserRepository,
      {
        log: jest.fn().mockResolvedValue(undefined),
      } as unknown as AdminAuditService,
      {
        findApprovedInRange: jest.fn(() => Promise.resolve(approvedLeaves)),
      } as unknown as GuardLeaveRepository,
      { shiftsChanged } as unknown as GuardShiftNotifier,
    );
  });

  afterEach(() => jest.useRealTimers());

  it('xếp đủ 21 ca một tuần cho 4 bảo vệ và không ghi gì khi mới xem trước', async () => {
    const result = await service.preview(WEEK);

    expect(result.totalSlots).toBe(21);
    expect(result.filledSlots).toBe(21);
    expect(result.unfilled).toEqual([]);
    expect(result.guards.reduce((sum, g) => sum + g.shifts, 0)).toBe(21);
    expect(replaceShifts).not.toHaveBeenCalled();
  });

  it('thiếu người thì báo ô trống và số bảo vệ cần có', async () => {
    const result = await service.preview({ ...WEEK, guardIds: [1, 2, 3] });

    expect(result.filledSlots).toBe(18);
    expect(result.unfilled.reduce((sum, u) => sum + u.missing, 0)).toBe(3);
    expect(result.requiredGuards).toBe(4);
  });

  it('không xếp vào ngày nghỉ đăng ký', async () => {
    const result = await service.preview({
      ...WEEK,
      leaves: [{ guardId: 1, date: '2026-11-03' }],
    });
    expect(
      result.proposals.filter(
        (p) => p.guardId === 1 && p.date === '2026-11-03',
      ),
    ).toEqual([]);
  });

  it('tự tránh ngày nghỉ của đơn đã duyệt', async () => {
    approvedLeaves.push({
      guardId: 2,
      fromDate: '2026-11-03',
      toDate: '2026-11-04',
    });
    const result = await service.preview(WEEK);
    expect(
      result.proposals.filter(
        (p) =>
          p.guardId === 2 &&
          (p.date === '2026-11-03' || p.date === '2026-11-04'),
      ),
    ).toEqual([]);
  });

  it('ca có sẵn đã phủ suất thì không xếp thêm, chạy lại không nhân đôi lịch', async () => {
    shifts.push(stored(1, '2026-11-02', '06:00', '14:00'));
    const result = await service.preview(WEEK);

    expect(result.totalSlots).toBe(20);
    expect(result.kept).toHaveLength(1);
    expect(
      result.proposals.some(
        (p) => p.date === '2026-11-02' && p.startTime === '06:00',
      ),
    ).toBe(false);
  });

  it('xếp lại chỉ thay ca thường, giữ ca đột xuất', async () => {
    shifts.push(
      stored(1, '2026-11-02', '06:00', '14:00'),
      stored(2, '2026-11-03', '09:00', '11:00', ShiftKind.EXTRA),
    );
    const result = await service.preview({ ...WEEK, replaceExisting: true });

    expect(result.replacedCount).toBe(1);
    expect(result.totalSlots).toBe(21);
    expect(result.kept.map((k) => k.startTime)).toEqual(['09:00']);
  });

  it('bỏ qua ô đã qua giờ bắt đầu trong ngày hôm nay', async () => {
    const result = await service.preview({
      ...WEEK,
      from: '2026-10-31',
      to: '2026-10-31',
    });
    // 12:00 trưa: ca sáng đã bắt đầu, còn ca chiều và đêm
    expect(result.totalSlots).toBe(2);
  });

  it('từ chối kỳ bắt đầu trong quá khứ', async () => {
    await expect(
      service.preview({ ...WEEK, from: '2026-10-30' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('không có bảo vệ đang hoạt động -> 400', async () => {
    findActiveGuards.mockResolvedValueOnce([]);
    await expect(service.preview(WEEK)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  const proposal = {
    guardId: 1,
    date: '2026-11-02',
    startTime: '06:00',
    endTime: '14:00',
    location: null,
    label: 'Sáng',
  };

  it('áp dụng ghi ca REGULAR kèm ghi chú và xóa ca được thay', async () => {
    const old = stored(2, '2026-11-02', '06:00', '14:00');
    shifts.push(old);
    const result = await service.apply(
      {
        from: WEEK.from,
        to: WEEK.to,
        shifts: [proposal],
        replaceExisting: true,
      },
      admin,
    );

    expect(result).toEqual({ created: 1, removed: 1 });
    const [removed, added] = replaceShifts.mock.calls[0] as [
      GuardShift[],
      GuardShift[],
    ];
    expect(removed).toEqual([old]);
    expect(added[0]).toMatchObject({
      guardId: 1,
      kind: ShiftKind.REGULAR,
      note: 'Xếp tự động',
      createdBy: admin.userId,
    });
  });

  it('áp dụng bị 409 nếu lịch vừa có ca trùng giờ, không ghi gì', async () => {
    shifts.push(stored(1, '2026-11-01', '22:00', '07:00'));
    await expect(
      service.apply(
        { from: WEEK.from, to: WEEK.to, shifts: [proposal] },
        admin,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(replaceShifts).not.toHaveBeenCalled();
  });

  it('áp dụng bị 409 nếu đơn nghỉ vừa được duyệt sau lúc xem trước', async () => {
    approvedLeaves.push({
      guardId: 1,
      fromDate: '2026-11-02',
      toDate: '2026-11-02',
    });
    await expect(
      service.apply(
        { from: WEEK.from, to: WEEK.to, shifts: [proposal] },
        admin,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(replaceShifts).not.toHaveBeenCalled();
  });

  it('áp dụng xong báo cả người có ca mới và người bị thay ca', async () => {
    shifts.push(stored(2, '2026-11-02', '06:00', '14:00'));
    await service.apply(
      {
        from: WEEK.from,
        to: WEEK.to,
        shifts: [proposal],
        replaceExisting: true,
      },
      admin,
    );
    expect(shiftsChanged).toHaveBeenCalledWith(
      1,
      expect.stringContaining('1 ca'),
    );
    expect(shiftsChanged).toHaveBeenCalledWith(
      2,
      expect.stringContaining('đã được gỡ'),
    );
  });

  it('áp dụng bị 400 nếu gán cho tài khoản không phải bảo vệ đang hoạt động', async () => {
    await expect(
      service.apply(
        {
          from: WEEK.from,
          to: WEEK.to,
          shifts: [{ ...proposal, guardId: 99 }],
        },
        admin,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('áp dụng bị 400 nếu ca nằm ngoài kỳ', async () => {
    await expect(
      service.apply(
        {
          from: WEEK.from,
          to: WEEK.to,
          shifts: [{ ...proposal, date: '2026-11-20' }],
        },
        admin,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
