import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { parseRuntimePolicy } from '../../system/util/runtime-parameter.policy';
import { ADMIN_POLICY } from '../../admin/util/admin-parameters.policy';

const configuredValues = new Map<string, string>();
const parameters = {
  readPolicy: jest.fn(async () =>
    parseRuntimePolicy(ADMIN_POLICY, configuredValues),
  ),
} as unknown as SystemParametersService;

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
    configuredValues.clear();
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
      parameters,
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

  describe('move', () => {
    const NOW = new Date('2026-09-20T12:00:00+07:00');
    const of = (guardId: number, date: string, start: string, end: string) =>
      Object.assign(shift(date, start, end, `${guardId}-${date}-${start}`), {
        guardId,
      });
    let moveShifts: jest.Mock;

    beforeEach(() => {
      configuredValues.clear();
      jest.useFakeTimers({ now: NOW, doNotFake: ['setImmediate'] });
      moveShifts = jest.fn().mockResolvedValue(undefined);
      const repository = (
        service as unknown as { repository: Record<string, unknown> }
      ).repository;
      repository.findByIds = jest.fn((ids: string[]) =>
        Promise.resolve(stored.filter((s) => ids.includes(s.id))),
      );
      repository.moveShifts = moveShifts;
      (userRepository as unknown as Record<string, unknown>).findActiveGuards =
        jest.fn((ids: number[]) =>
          Promise.resolve(ids.filter((id) => id < 100).map((id) => ({ id }))),
        );
    });

    afterEach(() => jest.useRealTimers());

    it('hai bảo vệ đổi ca cho nhau không bị báo trùng giờ', async () => {
      const a = of(14, '2026-09-28', '06:00', '14:00');
      const b = of(15, '2026-09-28', '06:00', '14:00');
      stored.push(a, b);
      await service.move(
        {
          moves: [
            { id: a.id, guardId: 15, date: a.shiftDate },
            { id: b.id, guardId: 14, date: b.shiftDate },
          ],
        },
        admin,
      );
      expect(moveShifts).toHaveBeenCalledTimes(1);
    });

    it('trùng ca của người nhận -> 409, không đổi ca nào', async () => {
      const a = of(14, '2026-09-28', '06:00', '14:00');
      stored.push(a, of(15, '2026-09-28', '10:00', '18:00'));
      await expect(
        service.move(
          { moves: [{ id: a.id, guardId: 15, date: a.shiftDate }] },
          admin,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(moveShifts).not.toHaveBeenCalled();
    });

    it('hai ca cùng kéo về một người bị trùng nhau -> 409', async () => {
      const a = of(14, '2026-09-28', '06:00', '14:00');
      const b = of(15, '2026-09-28', '06:00', '14:00');
      stored.push(a, b);
      await expect(
        service.move(
          {
            moves: [
              { id: a.id, guardId: 16, date: a.shiftDate },
              { id: b.id, guardId: 16, date: b.shiftDate },
            ],
          },
          admin,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('ca qua đêm kéo sang ngày trước trùng ca sáng hôm sau của người nhận', async () => {
      const night = of(14, '2026-09-29', '22:00', '06:00');
      stored.push(night, of(15, '2026-09-29', '05:00', '08:00'));
      await expect(
        service.move(
          { moves: [{ id: night.id, guardId: 15, date: '2026-09-28' }] },
          admin,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('không kéo được ca đã bắt đầu hoặc kéo về thời điểm đã qua', async () => {
      const started = of(14, '2026-09-20', '06:00', '14:00');
      const future = of(14, '2026-09-28', '06:00', '14:00');
      stored.push(started, future);
      await expect(
        service.move(
          { moves: [{ id: started.id, guardId: 14, date: '2026-09-28' }] },
          admin,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.move(
          { moves: [{ id: future.id, guardId: 14, date: '2026-09-19' }] },
          admin,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('không kéo vào ngày nghỉ đã duyệt của người nhận', async () => {
      const a = of(14, '2026-09-28', '06:00', '14:00');
      stored.push(a);
      approvedLeaves.push({
        guardId: 15,
        fromDate: '2026-09-28',
        toDate: '2026-09-29',
      });
      await expect(
        service.move(
          { moves: [{ id: a.id, guardId: 15, date: a.shiftDate }] },
          admin,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('người nhận không phải bảo vệ đang hoạt động -> 400', async () => {
      const a = of(14, '2026-09-28', '06:00', '14:00');
      stored.push(a);
      await expect(
        service.move(
          { moves: [{ id: a.id, guardId: 200, date: a.shiftDate }] },
          admin,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('báo một lần cho người nhận và người mất ca', async () => {
      const a = of(14, '2026-09-28', '06:00', '14:00');
      const b = of(14, '2026-09-29', '06:00', '14:00');
      stored.push(a, b);
      await service.move(
        {
          moves: [
            { id: a.id, guardId: 15, date: a.shiftDate },
            { id: b.id, guardId: 15, date: b.shiftDate },
          ],
        },
        admin,
      );
      expect(shiftsChanged).toHaveBeenCalledTimes(2);
      expect(shiftsChanged).toHaveBeenCalledWith(
        15,
        expect.stringContaining('2 ca trực'),
      );
      expect(shiftsChanged).toHaveBeenCalledWith(
        14,
        expect.stringContaining('chuyển cho người khác'),
      );
    });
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

  it('uses configured weekly repetition and preserves the original week-floor rule', async () => {
    configuredValues.set('MAX_SHIFT_REPEAT_WEEKS', '1');
    await create('2026-09-28', '06:00', '14:00', '2026-10-11');
    expect(stored).toHaveLength(2);
    await expect(
      create('2026-11-02', '06:00', '14:00', '2026-11-16'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(stored).toHaveLength(2);
  });
  it.each(['2026-11-02', '2026-11-03'])(
    'accepts a shift query within configured day difference: %s',
    async (to) => {
      configuredValues.set('MAX_SHIFT_QUERY_DAYS', '2');
      await expect(service.list({ from: '2026-11-01', to })).resolves.toEqual(
        [],
      );
    },
  );
  it('rejects a shift query one day beyond the configured difference', async () => {
    configuredValues.set('MAX_SHIFT_QUERY_DAYS', '2');
    await expect(
      service.list({ from: '2026-11-01', to: '2026-11-04' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
