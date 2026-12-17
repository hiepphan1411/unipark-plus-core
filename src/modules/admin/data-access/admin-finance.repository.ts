import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { GateAuditLog } from '../../vehicle-checkin/data-access/gate-audit-log.entity';
import type {
  ListSessionsQueryDto,
  ListTransactionsQueryDto,
} from '../dto/admin-finance.dto';

const TZ = 'Asia/Ho_Chi_Minh';
// Cột timestamp không múi giờ nhận now() của Postgres (GMT) -> coi là UTC, đổi sang ngày giờ VN
const localDate = (column: string) =>
  `((${column} AT TIME ZONE 'UTC') AT TIME ZONE '${TZ}')::date`;

// Dựng mệnh đề WHERE với tham số đánh số tự động - tránh ghép chuỗi giá trị người dùng vào SQL
class WhereBuilder {
  readonly clauses: string[] = [];
  readonly params: unknown[] = [];

  add(sql: (p: string) => string, value: unknown): void {
    this.params.push(value);
    this.clauses.push(sql(`$${this.params.length}`));
  }

  raw(sql: string): void {
    this.clauses.push(sql);
  }

  toSql(): string {
    return this.clauses.length ? `WHERE ${this.clauses.join(' AND ')}` : '';
  }

  next(value: unknown): string {
    this.params.push(value);
    return `$${this.params.length}`;
  }
}

const TX_SELECT = `
  t.id, t.amount::text AS "amount", t.type, t.status, t.method,
  t.reference_code AS "referenceCode", t.sepay_transaction_id::text AS "sepayTransactionId",
  t.created_at AT TIME ZONE 'UTC' AS "createdAt",
  u.id AS "userId", u.full_name AS "userFullName", u.email AS "userEmail"`;
const TX_FROM = `
  FROM transactions t
  LEFT JOIN wallets w ON w.id = t.wallet_id
  LEFT JOIN users u ON u.id = COALESCE(t.user_id, w.user_id)`;

const SESSION_SELECT = `
  s.id, s.entry_plate AS "entryPlate", s.exit_plate AS "exitPlate",
  s.entry_time AT TIME ZONE 'UTC' AS "entryTime", s.exit_time AT TIME ZONE 'UTC' AS "exitTime",
  s.status, s.fee_charged::text AS "feeCharged", s.card_uid AS "cardUid",
  (s.entry_image IS NOT NULL OR s.exit_image IS NOT NULL) AS "hasImages",
  u.id AS "userId", u.full_name AS "userFullName", u.email AS "userEmail"`;
const SESSION_FROM = `FROM parking_sessions s LEFT JOIN users u ON u.id = s.user_id`;

export interface TxRow {
  id: number;
  amount: string;
  type: string;
  status: string;
  method: string | null;
  referenceCode: string | null;
  sepayTransactionId: string | null;
  createdAt: Date;
  userId: number | null;
  userFullName: string | null;
  userEmail: string | null;
}

export interface SessionRow {
  id: string;
  entryPlate: string;
  exitPlate: string | null;
  entryTime: Date;
  exitTime: Date | null;
  status: string;
  feeCharged: string | null;
  cardUid: string | null;
  hasImages: boolean;
  userId: number | null;
  userFullName: string | null;
  userEmail: string | null;
}

@Injectable()
export class AdminFinanceRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  private txWhere(query: ListTransactionsQueryDto): WhereBuilder {
    const where = new WhereBuilder();
    if (query.type) where.add((p) => `t.type = ${p}`, query.type);
    if (query.status) where.add((p) => `t.status = ${p}`, query.status);
    if (query.method) where.add((p) => `t.method = ${p}`, query.method);
    if (query.from)
      where.add(
        (p) => `${localDate('t.created_at')} >= ${p}::date`,
        query.from,
      );
    if (query.to)
      where.add((p) => `${localDate('t.created_at')} <= ${p}::date`, query.to);
    const q = query.q?.trim();
    if (q) {
      const p = where.next(`%${q}%`);
      where.raw(
        `(t.reference_code ILIKE ${p} OR u.email ILIKE ${p} OR u.full_name ILIKE ${p} OR t.sepay_transaction_id::text ILIKE ${p})`,
      );
    }
    return where;
  }

  async findTransactions(
    query: ListTransactionsQueryDto,
  ): Promise<[TxRow[], number]> {
    const where = this.txWhere(query);
    const limit = where.next(query.limit);
    const offset = where.next((query.page - 1) * query.limit);
    const rows = await this.dataSource.query<TxRow[]>(
      `SELECT ${TX_SELECT} ${TX_FROM} ${where.toSql()} ORDER BY t.created_at DESC, t.id DESC LIMIT ${limit} OFFSET ${offset}`,
      where.params,
    );
    const count = this.txWhere(query);
    const [{ total }] = await this.dataSource.query<{ total: number }[]>(
      `SELECT COUNT(*)::int AS total ${TX_FROM} ${count.toSql()}`,
      count.params,
    );
    return [rows, total];
  }

  async transactionSummary(query: ListTransactionsQueryDto) {
    const where = this.txWhere(query);
    const rows = await this.dataSource.query<
      { type: string; status: string; count: number; amount: number }[]
    >(
      `SELECT t.type, t.status, COUNT(*)::int AS count, COALESCE(SUM(ABS(t.amount)), 0)::float AS amount
         ${TX_FROM} ${where.toSql()} GROUP BY t.type, t.status`,
      where.params,
    );
    const successAmountByType: Record<string, number> = {};
    const countByStatus: Record<string, number> = {};
    for (const row of rows) {
      countByStatus[row.status] = (countByStatus[row.status] ?? 0) + row.count;
      if (row.status === 'SUCCESS') {
        successAmountByType[row.type] =
          (successAmountByType[row.type] ?? 0) + row.amount;
      }
    }
    return { successAmountByType, countByStatus };
  }

  async findTransaction(id: number) {
    const [row] = await this.dataSource.query<
      (TxRow & {
        walletId: number | null;
        walletBalance: string | null;
        sepayRawPayload: Record<string, unknown> | null;
      })[]
    >(
      `SELECT ${TX_SELECT}, w.id AS "walletId", w.balance::text AS "walletBalance",
              t.sepay_raw_payload AS "sepayRawPayload"
         ${TX_FROM} WHERE t.id = $1`,
      [id],
    );
    return row ?? null;
  }

  private sessionWhere(query: ListSessionsQueryDto): WhereBuilder {
    const where = new WhereBuilder();
    if (query.status) where.add((p) => `s.status = ${p}`, query.status);
    if (query.owner === 'member') where.raw('s.user_id IS NOT NULL');
    if (query.owner === 'guest') where.raw('s.user_id IS NULL');
    if (query.from)
      where.add(
        (p) => `${localDate('s.entry_time')} >= ${p}::date`,
        query.from,
      );
    if (query.to)
      where.add((p) => `${localDate('s.entry_time')} <= ${p}::date`, query.to);
    const q = query.q?.trim();
    if (q) {
      const plate = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
      const p = where.next(`%${q}%`);
      const pp = where.next(`%${plate || q}%`);
      // Biển số lưu có thể còn dấu -/. tùy nguồn - so cả dạng đã bỏ ký tự đặc biệt
      where.raw(
        `(regexp_replace(upper(s.entry_plate), '[^A-Z0-9]', '', 'g') ILIKE ${pp}
          OR regexp_replace(upper(COALESCE(s.exit_plate, '')), '[^A-Z0-9]', '', 'g') ILIKE ${pp}
          OR u.email ILIKE ${p} OR u.full_name ILIKE ${p} OR s.card_uid ILIKE ${p})`,
      );
    }
    return where;
  }

  async findSessions(
    query: ListSessionsQueryDto,
  ): Promise<[SessionRow[], number]> {
    const where = this.sessionWhere(query);
    const limit = where.next(query.limit);
    const offset = where.next((query.page - 1) * query.limit);
    const rows = await this.dataSource.query<SessionRow[]>(
      `SELECT ${SESSION_SELECT} ${SESSION_FROM} ${where.toSql()} ORDER BY s.entry_time DESC LIMIT ${limit} OFFSET ${offset}`,
      where.params,
    );
    const count = this.sessionWhere(query);
    const [{ total }] = await this.dataSource.query<{ total: number }[]>(
      `SELECT COUNT(*)::int AS total ${SESSION_FROM} ${count.toSql()}`,
      count.params,
    );
    return [rows, total];
  }

  async findSession(id: string) {
    const [row] = await this.dataSource.query<
      (SessionRow & {
        entryImage: string | null;
        exitImage: string | null;
        packageName: string | null;
        vehiclePlate: string | null;
        entryConfirmedAt: Date | null;
      })[]
    >(
      `SELECT ${SESSION_SELECT}, s.entry_image AS "entryImage", s.exit_image AS "exitImage",
              p.name AS "packageName", v.plate AS "vehiclePlate",
              s.entry_confirmed_at AT TIME ZONE 'UTC' AS "entryConfirmedAt"
         ${SESSION_FROM}
         LEFT JOIN service_packages p ON p.id = s.package_id
         LEFT JOIN vehicles v ON v.id = s.vehicle_id
        WHERE s.id = $1`,
      [id],
    );
    return row ?? null;
  }

  /** Lượt vào/ra bằng tay hoặc nút khẩn cấp của phiên này - để đối chiếu khi có khiếu nại mất xe */
  findGateAuditBySession(sessionId: string): Promise<GateAuditLog[]> {
    return this.dataSource.getRepository(GateAuditLog).find({
      where: { sessionId },
      order: { chainSeq: 'ASC' },
    });
  }
}
