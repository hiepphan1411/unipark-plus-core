import { BadRequestException, Injectable } from '@nestjs/common';
import { AdminReportRepository } from '../data-access/admin-report.repository';
import { ReportQueryDto, ReportResponseDto } from '../dto/admin-reports.dto';

import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { ADMIN_POLICY } from '../util/admin-parameters.policy';

@Injectable()
export class AdminReportsService {
  constructor(
    private readonly repository: AdminReportRepository,
    private readonly parameters: SystemParametersService,
  ) {}

  async build(query: ReportQueryDto): Promise<ReportResponseDto> {
    const policy = await this.parameters.readPolicy(ADMIN_POLICY);
    const span =
      (Date.parse(query.to) - Date.parse(query.from)) / 86_400_000 + 1;
    if (!Number.isFinite(span) || span < 1 || span > policy.maxReportDays) {
      throw new BadRequestException(
        `Khoảng báo cáo phải từ 1 đến ${policy.maxReportDays} ngày (tính cả hai đầu).`,
      );
    }
    const [revenue, violationsByType, trafficByHour, sessions] =
      await Promise.all([
        this.repository.revenue(query.from, query.to, query.granularity),
        this.repository.violationsByType(query.from, query.to),
        this.repository.trafficByHour(query.from, query.to),
        this.repository.sessionTotals(query.from, query.to),
      ]);
    return {
      from: query.from,
      to: query.to,
      granularity: query.granularity,
      totals: {
        revenue: revenue.reduce(
          (sum, r) => sum + r.parkingFee + r.packagePurchase,
          0,
        ),
        topup: revenue.reduce((sum, r) => sum + r.topup, 0),
        refund: revenue.reduce((sum, r) => sum + r.refund, 0),
        netRevenue: revenue.reduce((sum, r) => sum + r.netRevenue, 0),
        entries: sessions.entries,
        exits: sessions.exits,
        violations: violationsByType.reduce((sum, v) => sum + v.count, 0),
        uniqueVehicles: sessions.uniqueVehicles,
        avgDurationMinutes: sessions.avgDurationMinutes,
      },
      revenue,
      violationsByType,
      trafficByHour,
    };
  }
}
