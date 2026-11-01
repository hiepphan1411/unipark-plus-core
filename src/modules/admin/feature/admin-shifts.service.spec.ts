import { BadRequestException, ConflictException } from '@nestjs/common';
import { AdminShiftsService } from './admin-shifts.service';
import { GuardShiftRepository } from '../data-access/guard-shift.repository';
import { GuardShift } from '../data-access/guard-shift.entity';
import { GuardLeaveRequest } from '../data-access/guard-leave.entity';
import { GuardLeaveRepository } from '../data-access/guard-leave.repository';
import { AdminUserRepository } from '../data-access/admin-user.repository';
import { AdminAuditService } from './admin-audit.service';
import { GuardShiftNotifier } from './guard-shift-notifier.service';
import { User } from '../../auth/data-access/user.entity';
import { UserRole } from '../../auth/util/auth.constants';
import { ShiftKind } from '../util/admin.constants';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

const admin: RequestUser = { userId: 1, role: UserRole.ADMIN, tokenVersion: 0 };

function shift(
  date: string,
  start: string,
  end: string,
  id = `${date}-${start}`,
): GuardShift {
  return Object.assign(new GuardShift(), {
    id,
    guardId: 14,
    shiftDate: date,
    startTime: start,
    endTime: end,
    kind: ShiftKind.REGULAR,
    location: null,
    note: null,
  });
}

describe('AdminShiftsService', () => {
  let stored: GuardShift[];
  let service: AdminShiftsService;
  let userRepository: jest.Mocked<Pick<AdminUserRepository, 'findById'>>;
  let approvedLeaves: Partial<GuardLeaveRequest>[];
  let shiftsChanged: jest.Mock;

  beforeEach(() => {
    stored = [];
    approvedLeaves = [];
    shiftsChanged = jest.fn();
    const repository = {
      findInRange: jest.fn((from: string, to: string) =>
        Promise.resolve(
          stored.filter((s) => s.shiftDate >= from && s.shiftDate <= to),
        ),
      ),
      saveMany: jest.fn((items: GuardShift[]) => {
        items.forEach((s, i) => (s.id ??= `new-${stored.length + i}`));
        stored.push(...items);
        return Promise.resolve(items);
      }),
      findById: jest.fn(),
      remove: jest.fn(),
    };
    userRepository = {
      findById: jest
        .fn()
        .mockResolvedValue(
          Object.assign(new User(), { id: 14, role: UserRole.SECURITY }),
        ),
    };
    service = new AdminShiftsService(
      repository as unknown as GuardShiftRepository,
      userRepository as unknown as AdminUserRepository,
      {
        log: jest.fn().mockResolvedValue(undefined),
      } as unknown as AdminAuditService,
      {
        findApprovedInRange: jest.fn(() => Promise.resolve(approvedLeaves)),
      } as unknown as GuardLeaveRepository,
      { shiftsChanged } as unknown as GuardShiftNotifier,
    );
  });

  const create = (
    date: string,
    startTime: string,
    endTime: string,
    repeatWeeklyUntil?: string,
  ) =>
    service.create(
      {
        guardId: 14,
        date,
        startTime,
        endTime,
        kind: ShiftKind.REGULAR,
        repeatWeeklyUntil,
      },
      admin,
    );

  it('lặp hằng tuần sinh đủ số ca', async () => {
    await create('2026-09-28', '06:00', '14:00', '2026-10-19');
    expect(stored.map((s) => s.shiftDate)).toEqual([
      '2026-09-28',
      '2026-10-05',
      '2026-10-12',
      '2026-10-19',
    ]);
  });

  it('ca qua đêm lấn sang sáng hôm sau bị coi là trùng', async () => {
    stored.push(shift('2026-09-28', '22:00', '06:00'));
    await expect(create('2026-09-29', '05:00', '08:00')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('ca nối tiếp đúng giờ kết thúc không bị coi là trùng', async () => {
    stored.push(shift('2026-09-28', '06:00', '14:00'));
    await expect(create('2026-09-28', '14:00', '22:00')).resolves.toHaveLength(
      1,
    );
  });

  it('chỉ xếp ca cho tài khoản bảo vệ', async () => {
    userRepository.findById.mockResolvedValue(
      Object.assign(new User(), { id: 3, role: UserRole.STUDENT }),
    );
    await expect(create('2026-09-28', '06:00', '14:00')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('giờ bắt đầu = giờ kết thúc bị từ chối', async () => {
    await expect(create('2026-09-28', '08:00', '08:00')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('không cho xếp tay vào ngày nghỉ đã duyệt', async () => {
    approvedLeaves.push({ fromDate: '2026-09-28', toDate: '2026-09-29' });
    await expect(create('2026-09-29', '06:00', '14:00')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(stored).toHaveLength(0);
  });

  it('xếp ca xong báo cho bảo vệ', async () => {
    await create('2026-09-28', '06:00', '14:00');
    expect(shiftsChanged).toHaveBeenCalledWith(
      14,
      expect.stringContaining('28/09/2026'),
    );
  });

  describe('statusOf', () => {
    const at = (time: string) =>
      jest.useFakeTimers({ now: new Date(`${time}+07:00`) });

    afterEach(() => jest.useRealTimers());

    it('không có ca nào thì báo không trực', async () => {
      at('2026-09-28T10:00:00');
      await expect(service.statusOf(14)).resolves.toEqual({
        onDuty: false,
        current: null,
        next: null,
      });
    });

    it('đang trong ca thì báo đang trực', async () => {
      stored.push(shift('2026-09-28', '06:00', '14:00'));
      at('2026-09-28T10:00:00');
      const status = await service.statusOf(14);
      expect(status.onDuty).toBe(true);
      expect(status.current?.date).toBe('2026-09-28');
    });

    it('ca đêm hôm qua chưa kết thúc vẫn là đang trực', async () => {
      stored.push(shift('2026-09-27', '22:00', '06:00'));
      at('2026-09-28T02:00:00');
      await expect(service.statusOf(14)).resolves.toMatchObject({
        onDuty: true,
      });
    });

    it('đến sớm 30 phút trước giờ vào ca tính là đang trực', async () => {
      stored.push(shift('2026-09-28', '14:00', '22:00'));
      at('2026-09-28T13:30:00');
      await expect(service.statusOf(14)).resolves.toMatchObject({
        onDuty: true,
      });
    });

    it('ngoài giờ ca thì báo không trực kèm ca kế tiếp', async () => {
      stored.push(
        shift('2026-09-28', '06:00', '14:00'),
        shift('2026-09-30', '14:00', '22:00'),
      );
      at('2026-09-28T15:00:00');
      const status = await service.statusOf(14);
      expect(status.onDuty).toBe(false);
      expect(status.next?.date).toBe('2026-09-30');
    });

    it('tính theo giờ VN dù máy chủ chạy UTC', async () => {
      stored.push(shift('2026-09-28', '01:00', '05:00'));
      // 18:00 UTC ngày 27 = 01:00 ngày 28 giờ VN
      jest.useFakeTimers({ now: new Date('2026-09-27T18:00:00Z') });
      await expect(service.statusOf(14)).resolves.toMatchObject({
        onDuty: true,
      });
    });
  });
});
