import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ReportGranularity } from '../util/admin.constants';

const TZ = 'Asia/Ho_Chi_Minh';
// Cột không múi giờ nhận now() GMT -> coi là UTC rồi đổi giờ VN
const local = (column: string) =>
  `((${column} AT TIME ZONE 'UTC') AT TIME ZONE '${TZ}')`;

// Chỉ nhận giá trị enum đã kiểm tra nên ghép thẳng vào date_trunc an toàn
const TRUNC: Record<ReportGranularity, string> = {
  [ReportGranularity.DAY]: 'day',
  [ReportGranularity.WEEK]: 'week',
  [ReportGranularity.MONTH]: 'month',
};

@Injectable()
export class AdminReportRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  revenue(from: string, to: string, granularity: ReportGranularity) {
    const unit = TRUNC[granularity];
    return this.dataSource.query<
      {
        bucket: string;
        parkingFee: number;
        packagePurchase: number;
        refund: number;
        netRevenue: number;
        topup: number;
      }[]
    >(
      `WITH b AS (
         SELECT generate_series(date_trunc('${unit}', $1::date), date_trunc('${unit}', $2::date), interval '1 ${unit}')::date AS bucket
       ),
       t AS (
         SELECT date_trunc('${unit}', ${local('created_at')})::date AS bucket, type, ABS(amount) AS amount
           FROM transactions
          WHERE status = 'SUCCESS' AND ${local('created_at')}::date BETWEEN $1::date AND $2::date
       )
       SELECT to_char(b.bucket, 'YYYY-MM-DD') AS bucket,
              COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'PARKING_FEE'), 0)::float AS "parkingFee",
              COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'PACKAGE_PURCHASE'), 0)::float AS "packagePurchase",
              COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'REFUND'), 0)::float AS "refund",
              (COALESCE(SUM(t.amount) FILTER (WHERE t.type IN ('PARKING_FEE', 'PACKAGE_PURCHASE')), 0)
               - COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'REFUND'), 0))::float AS "netRevenue",
              COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'TOPUP'), 0)::float AS "topup"
         FROM b LEFT JOIN t ON t.bucket = b.bucket
        GROUP BY b.bucket ORDER BY b.bucket`,
      [from, to],
    );
  }

  violationsByType(from: string, to: string) {
    return this.dataSource.query<
      { type: string; count: number; points: number }[]
    >(
      `SELECT event_type::text AS type, COUNT(*)::int AS count, COALESCE(SUM(points_before - points_after), 0)::int AS points
         FROM reputation_events
        WHERE (occurred_at AT TIME ZONE '${TZ}')::date BETWEEN $1::date AND $2::date
          AND event_type::text IN ('VIOLATION_MINOR', 'VIOLATION_MODERATE', 'VIOLATION_SEVERE', 'FRAUD_SUSPECTED', 'OVERNIGHT_STAY')
        GROUP BY event_type ORDER BY count DESC`,
      [from, to],
    );
  }

  trafficByHour(from: string, to: string) {
    return this.dataSource.query<
      { hour: number; entries: number; exits: number }[]
    >(
      `WITH h AS (SELECT generate_series(0, 23) AS hour)
       SELECT h.hour,
         (SELECT COUNT(*)::int FROM parking_sessions s
           WHERE ${local('s.entry_time')}::date BETWEEN $1::date AND $2::date
             AND EXTRACT(HOUR FROM ${local('s.entry_time')}) = h.hour) AS entries,
         (SELECT COUNT(*)::int FROM parking_sessions s
           WHERE s.exit_time IS NOT NULL AND ${local('s.exit_time')}::date BETWEEN $1::date AND $2::date
             AND EXTRACT(HOUR FROM ${local('s.exit_time')}) = h.hour) AS exits
       FROM h ORDER BY h.hour`,
      [from, to],
    );
  }

  async sessionTotals(from: string, to: string) {
    const [row] = await this.dataSource.query<
      {
        entries: number;
        exits: number;
        uniqueVehicles: number;
        avgDurationMinutes: number;
      }[]
    >(
      `SELECT COUNT(*)::int AS entries,
              COUNT(*) FILTER (WHERE exit_time IS NOT NULL)::int AS exits,
              COUNT(DISTINCT regexp_replace(upper(entry_plate), '[^A-Z0-9]', '', 'g'))::int AS "uniqueVehicles",
              COALESCE(ROUND(AVG(EXTRACT(EPOCH FROM (exit_time - entry_time)) / 60)
                FILTER (WHERE exit_time IS NOT NULL)), 0)::int AS "avgDurationMinutes"
         FROM parking_sessions
        WHERE ${local('entry_time')}::date BETWEEN $1::date AND $2::date`,
      [from, to],
    );
    return row;
  }
}
