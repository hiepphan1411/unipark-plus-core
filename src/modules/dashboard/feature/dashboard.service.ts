import { BadRequestException, Injectable } from '@nestjs/common';
import {
  DashboardRepository,
  type DateRange,
} from '../data-access/dashboard.repository';
import { DashboardQueryDto } from '../dto/dashboard-query.dto';
import {
  AdminDashboardResponseDto,
  ReputationBucketDto,
} from '../dto/admin-dashboard-response.dto';
import { GuardDashboardResponseDto } from '../dto/guard-dashboard-response.dto';
import {
  DASHBOARD_TIMEZONE,
  DashboardErrorMessage,
  MAX_CUSTOM_RANGE_DAYS,
} from '../util/dashboard.constants';

const DAY_MS = 24 * 60 * 60 * 1000;

// Ngày hôm nay theo giờ VN dạng YYYY-MM-DD - en-CA cho sẵn đúng định dạng này
function todayInTimezone(tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
}

function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

function spanDays(range: DateRange): number {
  return (Date.parse(range.to) - Date.parse(range.from)) / DAY_MS + 1;
}
import {
  REPUTATION_POLICY,
  reputationLevels,
} from '../../reputation/util/reputation-parameters.policy';
import { ADMIN_POLICY } from '../../admin/util/admin-parameters.policy';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { SystemSettingsService } from '../../system/feature/settings/system-settings.service';

@Injectable()
export class DashboardService {
  constructor(
    private readonly repository: DashboardRepository,
    private readonly settingsService: SystemSettingsService,
    private readonly parameters: SystemParametersService,
  ) {}

  // from/to ưu tiên hơn days; không có thì lấy N ngày gần nhất tính cả hôm nay
  resolveRange(
    query: DashboardQueryDto,
    maxDays = MAX_CUSTOM_RANGE_DAYS,
  ): DateRange {
    if (!query.from && !query.to) {
      const to = todayInTimezone(DASHBOARD_TIMEZONE);
      return { from: shiftDate(to, -(query.days - 1)), to };
    }
    if (!query.from || !query.to) {
      throw new BadRequestException(DashboardErrorMessage.RANGE_INCOMPLETE);
    }
    const range = { from: query.from, to: query.to };
    const span = spanDays(range);
    if (!Number.isFinite(span) || span < 1) {
      throw new BadRequestException(DashboardErrorMessage.RANGE_INVALID);
    }
    if (span > maxDays) {
      throw new BadRequestException(`Khoảng thời gian tối đa ${maxDays} ngày`);
    }
    return range;
  }

  async getAdminStats(
    query: DashboardQueryDto,
  ): Promise<AdminDashboardResponseDto> {
    const tz = DASHBOARD_TIMEZONE;
    const levels = reputationLevels(
      await this.parameters.readPolicy(REPUTATION_POLICY),
    );
    const policy = await this.parameters.readPolicy(ADMIN_POLICY);
    const range = this.resolveRange(query, policy.maxCustomRangeDays);
    const totalSlots =
      await this.settingsService.getNumber('parking.totalSlots');
    const [
      kpis,
      revenueByDay,
      trafficByDay,
      violationsByDay,
      points,
      usersByRole,
      lowReputationUsers,
    ] = await Promise.all([
      this.repository.adminKpis(tz, range),
      this.repository.revenueByDay(tz, range),
      this.repository.trafficByDay(tz, range),
      this.repository.violationsByDay(tz, range),
      this.repository.memberReputationPoints(),
      this.repository.usersByRole(),
      this.repository.lowReputationUsers(policy.lowReputationLimit),
    ]);

    return {
      days: spanDays(range),
      from: range.from,
      to: range.to,
      kpis: {
        revenue: { value: kpis.revenue, previous: kpis.revenuePrev },
        refund: { value: kpis.refund, previous: kpis.refundPrev },
        netRevenue: {
          value: kpis.revenue - kpis.refund,
          previous: kpis.revenuePrev - kpis.refundPrev,
        },
        revenueToday: kpis.revenueToday,
        revenueMonth: kpis.revenueMonth,
        totalSlots,
        slotsAvailable: Math.max(0, totalSlots - kpis.vehiclesParked),
        entries: { value: kpis.entries, previous: kpis.entriesPrev },
        vehiclesParked: kpis.vehiclesParked,
        violations: { value: kpis.violations, previous: kpis.violationsPrev },
        openComplaints: kpis.openComplaints,
        members: kpis.members,
        avgReputation: kpis.avgReputation,
      },
      revenueByDay,
      trafficByDay,
      violationsByDay,
      reputationDistribution: this.toReputationBuckets(points, levels),
      usersByRole,
      lowReputationUsers,
    };
  }

  async getGuardStats(): Promise<GuardDashboardResponseDto> {
    const policy = await this.parameters.readPolicy(ADMIN_POLICY);
    const tz = DASHBOARD_TIMEZONE;
    const [kpis, hourlyTraffic, recentSessions, pendingReviews] =
      await Promise.all([
        this.repository.guardKpis(tz),
        this.repository.hourlyTrafficToday(tz),
        this.repository.recentSessions(policy.recentSessionsLimit),
        this.repository.pendingReviews(policy.pendingReviewsLimit),
      ]);
    const totalSlots =
      await this.settingsService.getNumber('parking.totalSlots');
    return {
      kpis: {
        ...kpis,
        totalSlots,
        slotsAvailable: Math.max(0, totalSlots - kpis.vehiclesParked),
      },
      hourlyTraffic,
      recentSessions,
      pendingReviews,
    };
  }

  // Dùng chung ngưỡng nhãn với ReputationModule để dashboard và app không lệch nhau
  private toReputationBuckets(
    points: { point: number; count: number }[],
    levels: ReturnType<typeof reputationLevels>,
  ): ReputationBucketDto[] {
    const buckets = levels.map((level) => ({
      label: level.label,
      min: Number.isFinite(level.min) ? level.min : 0,
      count: 0,
    }));
    for (const { point, count } of points) {
      const index = levels.findIndex((level) => point >= level.min);
      buckets[index].count += count;
    }
    return buckets;
  }
}
