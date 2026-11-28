import { BadRequestException } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { REPUTATION_POLICY } from '../../reputation/util/reputation-parameters.policy';
import { parseRuntimePolicy } from '../../system/util/runtime-parameter.policy';
import { DashboardQueryDto } from '../dto/dashboard-query.dto';
import { SystemSettingsService } from '../../system/feature/settings/system-settings.service';
import { DashboardRepository } from '../data-access/dashboard.repository';
import { DASHBOARD_TIMEZONE } from '../util/dashboard.constants';

describe('DashboardService', () => {
  let repository: jest.Mocked<
    Pick<
      DashboardRepository,
      | 'adminKpis'
      | 'revenueByDay'
      | 'trafficByDay'
      | 'violationsByDay'
      | 'memberReputationPoints'
      | 'usersByRole'
      | 'lowReputationUsers'
      | 'guardKpis'
      | 'hourlyTrafficToday'
      | 'recentSessions'
      | 'pendingReviews'
    >
  >;
  let service: DashboardService;
  let parameters: jest.Mocked<Pick<SystemParametersService, 'readPolicy'>>;

  beforeEach(() => {
    repository = {
      adminKpis: jest.fn().mockResolvedValue({
        revenue: 300,
        revenuePrev: 200,
        refund: 40,
        refundPrev: 10,
        revenueToday: 50,
        revenueMonth: 900,
        entries: 10,
        entriesPrev: 8,
        vehiclesParked: 4,
        violations: 2,
        violationsPrev: 5,
        openComplaints: 1,
        members: 20,
        avgReputation: 88.5,
      }),
      revenueByDay: jest.fn().mockResolvedValue([]),
      trafficByDay: jest.fn().mockResolvedValue([]),
      violationsByDay: jest.fn().mockResolvedValue([]),
      memberReputationPoints: jest.fn().mockResolvedValue([
        { point: 100, count: 3 },
        { point: 90, count: 1 },
        { point: 75, count: 2 },
        { point: 50, count: 1 },
        { point: 49, count: 4 },
        { point: 0, count: 2 },
      ]),
      usersByRole: jest.fn().mockResolvedValue([]),
      lowReputationUsers: jest.fn().mockResolvedValue([]),
      guardKpis: jest.fn().mockResolvedValue({
        vehiclesParked: 4,
        entriesToday: 12,
        exitsToday: 8,
        pendingReviews: 2,
        walkInsParked: 1,
      }),
      hourlyTrafficToday: jest.fn().mockResolvedValue([]),
      recentSessions: jest.fn().mockResolvedValue([]),
      pendingReviews: jest.fn().mockResolvedValue([]),
    };
    parameters = {
      readPolicy: jest
        .fn()
        .mockImplementation(async (policy) =>
          parseRuntimePolicy(policy, new Map()),
        ),
    };
    service = new DashboardService(
      repository as unknown as DashboardRepository,
      {
        getNumber: jest.fn().mockResolvedValue(500),
      } as unknown as SystemSettingsService,
      parameters as unknown as SystemParametersService,
    );
  });

  const query = (q: Partial<DashboardQueryDto>) =>
    Object.assign(new DashboardQueryDto(), q);

  it('gom KPI kỳ này/kỳ trước và truy vấn theo giờ Việt Nam', async () => {
    const result = await service.getAdminStats(
      query({ from: '2026-09-01', to: '2026-09-30' }),
    );

    expect(result.days).toBe(30);
    expect(result.kpis.revenue).toEqual({ value: 300, previous: 200 });
    expect(result.kpis.refund).toEqual({ value: 40, previous: 10 });
    expect(result.kpis.netRevenue).toEqual({ value: 260, previous: 190 });
    expect(result.kpis.violations).toEqual({ value: 2, previous: 5 });
    expect(repository.revenueByDay).toHaveBeenCalledWith(DASHBOARD_TIMEZONE, {
      from: '2026-09-01',
      to: '2026-09-30',
    });
  });

  it('không có from/to thì lấy N ngày gần nhất tính cả hôm nay', () => {
    const range = service.resolveRange(query({ days: 7 }));

    const span =
      (Date.parse(range.to) - Date.parse(range.from)) / 86_400_000 + 1;
    expect(span).toBe(7);
  });

  it.each<[Partial<DashboardQueryDto>, string]>([
    [{ from: '2026-09-01' }, 'thiếu to'],
    [{ from: '2026-09-10', to: '2026-09-01' }, 'from sau to'],
    [{ from: '2025-01-01', to: '2026-09-01' }, 'dài hơn 366 ngày'],
  ])('khoảng tùy chỉnh không hợp lệ (%j - %s) → 400', (q) => {
    expect(() => service.resolveRange(query(q))).toThrow(BadRequestException);
  });

  it('chia điểm uy tín theo đúng ngưỡng nhãn 90/70/50/30', async () => {
    const result = await service.getAdminStats(query({ days: 7 }));

    expect(result.reputationDistribution).toEqual([
      { label: 'Xuất sắc', min: 90, count: 4 },
      { label: 'Tốt', min: 70, count: 2 },
      { label: 'Cần cải thiện', min: 50, count: 1 },
      { label: 'Cảnh báo', min: 30, count: 4 },
      { label: 'Hạn chế', min: 0, count: 2 },
    ]);
  });

  it('dashboard bảo vệ trả KPI + dữ liệu theo giờ hôm nay', async () => {
    const result = await service.getGuardStats();

    expect(result.kpis.pendingReviews).toBe(2);
    expect(result.kpis.slotsAvailable).toBe(496);
    expect(repository.hourlyTrafficToday).toHaveBeenCalledWith(
      DASHBOARD_TIMEZONE,
    );
  });

  it('uses changed reputation thresholds consistently in dashboard distribution', async () => {
    parameters.readPolicy.mockImplementation(async (policy) =>
      policy === REPUTATION_POLICY
        ? {
            ...parseRuntimePolicy(REPUTATION_POLICY, new Map()),
            excellentThreshold: 95,
            goodThreshold: 80,
            improvementThreshold: 60,
          }
        : parseRuntimePolicy(policy, new Map()),
    );
    const response = await service.getAdminStats(query({ days: 7 }));
    expect(response.reputationDistribution.map((b) => b.min)).toEqual([
      95, 80, 60, 30, 0,
    ]);
    expect(response.reputationDistribution.map((b) => b.count)).toEqual([
      3, 1, 2, 5, 2,
    ]);
  });

  it('uses configured dashboard range and widget limits', async () => {
    parameters.readPolicy.mockImplementation(async (policy) =>
      parseRuntimePolicy(
        policy,
        new Map([
          ['MAX_CUSTOM_RANGE_DAYS', '2'],
          ['LOW_REPUTATION_LIMIT', '2'],
          ['RECENT_SESSIONS_LIMIT', '3'],
          ['PENDING_REVIEWS_LIMIT', '4'],
        ]),
      ),
    );
    await service.getAdminStats(
      query({ from: '2026-11-01', to: '2026-11-02' }),
    );
    expect(repository.lowReputationUsers).toHaveBeenCalledWith(2);
    await expect(
      service.getAdminStats(query({ from: '2026-11-01', to: '2026-11-03' })),
    ).rejects.toThrow('tối đa 2 ngày');
    await service.getGuardStats();
    expect(repository.recentSessions).toHaveBeenCalledWith(3);
    expect(repository.pendingReviews).toHaveBeenCalledWith(4);
  });
});
