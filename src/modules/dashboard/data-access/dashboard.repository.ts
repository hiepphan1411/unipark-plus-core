import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

// Cột timestamp không múi giờ nhận now() của Postgres (session GMT) nên coi là UTC rồi đổi sang giờ VN
const localTs = (column: string) =>
  `((${column} AT TIME ZONE 'UTC') AT TIME ZONE $1)`;
// Chuỗi ngày trong kỳ [$2, $3] (ngày theo giờ VN) - LEFT JOIN để ngày trống vẫn có dòng 0
const DAY_SERIES = `
  SELECT generate_series($2::date, $3::date, interval '1 day')::date AS day`;

/** Kỳ thống kê theo ngày giờ VN, dạng 'YYYY-MM-DD', tính cả 2 đầu */
export interface DateRange {
  from: string;
  to: string;
}

const REVENUE_TYPES = `('PARKING_FEE', 'PACKAGE_PURCHASE')`;
const MEMBER_ROLES = `('student', 'lecturer')`;

export interface AdminKpiRow {
  revenue: number;
  revenuePrev: number;
  refund: number;
  refundPrev: number;
  revenueToday: number;
  revenueMonth: number;
  entries: number;
  entriesPrev: number;
  vehiclesParked: number;
  violations: number;
  violationsPrev: number;
  openComplaints: number;
  members: number;
  avgReputation: number;
}

export interface GuardKpiRow {
  vehiclesParked: number;
  entriesToday: number;
  exitsToday: number;
  pendingReviews: number;
  walkInsParked: number;
}

// Chỉ đọc - các truy vấn tổng hợp cho dashboard, trả số đã ép kiểu float/int từ SQL
@Injectable()
export class DashboardRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async adminKpis(tz: string, range: DateRange): Promise<AdminKpiRow> {
    const [row] = await this.dataSource.query<AdminKpiRow[]>(
      `
      WITH b AS (
        -- Kỳ trước: cùng số ngày, liền ngay trước kỳ đang xem
        SELECT (now() AT TIME ZONE $1)::date AS today,
               $2::date AS cur_from,
               $3::date AS cur_to,
               $2::date - ($3::date - $2::date + 1) AS prev_from
      )
      SELECT
        (SELECT COALESCE(SUM(ABS(amount)) FILTER (WHERE ${localTs('created_at')}::date BETWEEN b.cur_from AND b.cur_to), 0)::float
           FROM transactions WHERE status = 'SUCCESS' AND type IN ${REVENUE_TYPES}) AS "revenue",
        (SELECT COALESCE(SUM(ABS(amount)) FILTER (WHERE ${localTs('created_at')}::date BETWEEN b.prev_from AND b.cur_from - 1), 0)::float
           FROM transactions WHERE status = 'SUCCESS' AND type IN ${REVENUE_TYPES}) AS "revenuePrev",
        (SELECT COALESCE(SUM(ABS(amount)) FILTER (WHERE ${localTs('created_at')}::date BETWEEN b.cur_from AND b.cur_to), 0)::float
           FROM transactions WHERE status = 'SUCCESS' AND type = 'REFUND') AS "refund",
        (SELECT COALESCE(SUM(ABS(amount)) FILTER (WHERE ${localTs('created_at')}::date BETWEEN b.prev_from AND b.cur_from - 1), 0)::float
           FROM transactions WHERE status = 'SUCCESS' AND type = 'REFUND') AS "refundPrev",
        (SELECT COALESCE(SUM(ABS(amount)) FILTER (WHERE ${localTs('created_at')}::date = b.today), 0)::float
           FROM transactions WHERE status = 'SUCCESS' AND type IN ${REVENUE_TYPES}) AS "revenueToday",
        (SELECT COALESCE(SUM(ABS(amount)) FILTER (WHERE date_trunc('month', ${localTs('created_at')}) = date_trunc('month', b.today::timestamp)), 0)::float
           FROM transactions WHERE status = 'SUCCESS' AND type IN ${REVENUE_TYPES}) AS "revenueMonth",
        (SELECT COUNT(*) FILTER (WHERE ${localTs('entry_time')}::date BETWEEN b.cur_from AND b.cur_to)::int FROM parking_sessions) AS "entries",
        (SELECT COUNT(*) FILTER (WHERE ${localTs('entry_time')}::date BETWEEN b.prev_from AND b.cur_from - 1)::int FROM parking_sessions) AS "entriesPrev",
        (SELECT COUNT(*)::int FROM parking_sessions WHERE status = 'checked_in') AS "vehiclesParked",
        (SELECT COUNT(*) FILTER (WHERE (occurred_at AT TIME ZONE $1)::date BETWEEN b.cur_from AND b.cur_to)::int
           FROM reputation_events WHERE event_type::text LIKE 'VIOLATION_%') AS "violations",
        (SELECT COUNT(*) FILTER (WHERE (occurred_at AT TIME ZONE $1)::date BETWEEN b.prev_from AND b.cur_from - 1)::int
           FROM reputation_events WHERE event_type::text LIKE 'VIOLATION_%') AS "violationsPrev",
        (SELECT COUNT(*)::int FROM reputation_complaints WHERE status IN ('PENDING', 'ESCALATED')) AS "openComplaints",
        (SELECT COUNT(*)::int FROM users WHERE is_delete = false AND role IN ${MEMBER_ROLES}) AS "members",
        (SELECT COALESCE(ROUND(AVG(reputation_point)::numeric, 1), 0)::float
           FROM users WHERE is_delete = false AND role IN ${MEMBER_ROLES}) AS "avgReputation"
      FROM b
      `,
      [tz, range.from, range.to],
    );
    return row;
  }

  revenueByDay(tz: string, range: DateRange) {
    return this.dataSource.query<
      {
        date: string;
        parkingFee: number;
        packagePurchase: number;
        refund: number;
        netRevenue: number;
      }[]
    >(
      `
      WITH d AS (${DAY_SERIES})
      SELECT to_char(d.day, 'YYYY-MM-DD') AS "date",
        COALESCE(SUM(ABS(t.amount)) FILTER (WHERE t.type = 'PARKING_FEE'), 0)::float AS "parkingFee",
        COALESCE(SUM(ABS(t.amount)) FILTER (WHERE t.type = 'PACKAGE_PURCHASE'), 0)::float AS "packagePurchase",
        COALESCE(SUM(ABS(t.amount)) FILTER (WHERE t.type = 'REFUND'), 0)::float AS "refund",
        (COALESCE(SUM(ABS(t.amount)) FILTER (WHERE t.type IN ${REVENUE_TYPES}), 0)
         - COALESCE(SUM(ABS(t.amount)) FILTER (WHERE t.type = 'REFUND'), 0))::float AS "netRevenue"
      FROM d
      LEFT JOIN transactions t
        ON t.status = 'SUCCESS' AND t.type IN ('PARKING_FEE', 'PACKAGE_PURCHASE', 'REFUND')
       AND ${localTs('t.created_at')}::date = d.day
      GROUP BY d.day ORDER BY d.day
      `,
      [tz, range.from, range.to],
    );
  }

  trafficByDay(tz: string, range: DateRange) {
    return this.dataSource.query<
      { date: string; entries: number; exits: number }[]
    >(
      `
      WITH d AS (${DAY_SERIES})
      SELECT to_char(d.day, 'YYYY-MM-DD') AS "date",
        (SELECT COUNT(*)::int FROM parking_sessions s WHERE ${localTs('s.entry_time')}::date = d.day) AS "entries",
        (SELECT COUNT(*)::int FROM parking_sessions s WHERE s.exit_time IS NOT NULL AND ${localTs('s.exit_time')}::date = d.day) AS "exits"
      FROM d ORDER BY d.day
      `,
      [tz, range.from, range.to],
    );
  }

  violationsByDay(tz: string, range: DateRange) {
    return this.dataSource.query<
      { date: string; minor: number; moderate: number; severe: number }[]
    >(
      `
      WITH d AS (${DAY_SERIES})
      SELECT to_char(d.day, 'YYYY-MM-DD') AS "date",
        COUNT(e.id) FILTER (WHERE e.event_type = 'VIOLATION_MINOR')::int AS "minor",
        COUNT(e.id) FILTER (WHERE e.event_type = 'VIOLATION_MODERATE')::int AS "moderate",
        COUNT(e.id) FILTER (WHERE e.event_type = 'VIOLATION_SEVERE')::int AS "severe"
      FROM d
      LEFT JOIN reputation_events e ON (e.occurred_at AT TIME ZONE $1)::date = d.day
      GROUP BY d.day ORDER BY d.day
      `,
      [tz, range.from, range.to],
    );
  }

  memberReputationPoints(): Promise<{ point: number; count: number }[]> {
    return this.dataSource.query(
      `SELECT reputation_point AS "point", COUNT(*)::int AS "count"
         FROM users WHERE is_delete = false AND role IN ${MEMBER_ROLES}
        GROUP BY reputation_point`,
    );
  }

  usersByRole(): Promise<{ role: string; count: number }[]> {
    return this.dataSource.query(
      `SELECT role, COUNT(*)::int AS "count" FROM users
        WHERE is_delete = false GROUP BY role ORDER BY "count" DESC`,
    );
  }

  lowReputationUsers(limit: number) {
    return this.dataSource.query<
      {
        id: number;
        fullName: string | null;
        email: string;
        role: string;
        reputationPoint: number;
      }[]
    >(
      `SELECT id, full_name AS "fullName", email, role, reputation_point AS "reputationPoint"
         FROM users WHERE is_delete = false AND role IN ${MEMBER_ROLES}
        ORDER BY reputation_point ASC, id ASC LIMIT $1`,
      [limit],
    );
  }

  async guardKpis(tz: string): Promise<GuardKpiRow> {
    const [row] = await this.dataSource.query<GuardKpiRow[]>(
      `
      SELECT
        (SELECT COUNT(*)::int FROM parking_sessions WHERE status = 'checked_in') AS "vehiclesParked",
        (SELECT COUNT(*)::int FROM parking_sessions
          WHERE ${localTs('entry_time')}::date = (now() AT TIME ZONE $1)::date) AS "entriesToday",
        (SELECT COUNT(*)::int FROM parking_sessions
          WHERE exit_time IS NOT NULL AND ${localTs('exit_time')}::date = (now() AT TIME ZONE $1)::date) AS "exitsToday",
        (SELECT COUNT(*)::int FROM reputation_complaints WHERE status = 'PENDING') AS "pendingReviews",
        (SELECT COUNT(*)::int FROM parking_sessions WHERE status = 'checked_in' AND user_id IS NULL) AS "walkInsParked"
      `,
      [tz],
    );
    return row;
  }

  hourlyTrafficToday(tz: string) {
    return this.dataSource.query<
      { hour: number; entries: number; exits: number }[]
    >(
      `
      WITH h AS (SELECT generate_series(0, 23) AS hour),
      today AS (SELECT (now() AT TIME ZONE $1)::date AS day)
      SELECT h.hour AS "hour",
        (SELECT COUNT(*)::int FROM parking_sessions s, today
          WHERE ${localTs('s.entry_time')}::date = today.day
            AND EXTRACT(HOUR FROM ${localTs('s.entry_time')}) = h.hour) AS "entries",
        (SELECT COUNT(*)::int FROM parking_sessions s, today
          WHERE s.exit_time IS NOT NULL
            AND ${localTs('s.exit_time')}::date = today.day
            AND EXTRACT(HOUR FROM ${localTs('s.exit_time')}) = h.hour) AS "exits"
      FROM h ORDER BY h.hour
      `,
      [tz],
    );
  }

  // AT TIME ZONE 'UTC' biến cột không múi giờ thành timestamptz để client nhận đúng thời điểm
  recentSessions(limit: number) {
    return this.dataSource.query<
      {
        id: string;
        plate: string;
        entryTime: Date;
        exitTime: Date | null;
        status: string;
      }[]
    >(
      `SELECT id, COALESCE(exit_plate, entry_plate) AS "plate",
              entry_time AT TIME ZONE 'UTC' AS "entryTime",
              exit_time AT TIME ZONE 'UTC' AS "exitTime",
              status
         FROM parking_sessions ORDER BY entry_time DESC LIMIT $1`,
      [limit],
    );
  }

  pendingReviews(limit: number) {
    return this.dataSource.query<
      {
        id: string;
        source: string;
        userName: string | null;
        eventType: string;
        impactPoints: number;
        evidenceUrl: string | null;
        submittedAt: Date;
      }[]
    >(
      `SELECT c.id, c.source, u.full_name AS "userName",
              e.event_type AS "eventType", e.impact_points AS "impactPoints",
              e.evidence_url AS "evidenceUrl", c.submitted_at AS "submittedAt"
         FROM reputation_complaints c
         JOIN reputation_events e ON e.id = c.origin_event_id
         LEFT JOIN users u ON u.id = c.user_id
        WHERE c.status = 'PENDING'
        ORDER BY c.submitted_at DESC LIMIT $1`,
      [limit],
    );
  }
}
