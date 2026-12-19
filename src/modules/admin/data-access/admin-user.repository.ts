import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, In, Repository } from 'typeorm';
import { User } from '../../auth/data-access/user.entity';
import { UserRole, UserStatus } from '../../auth/util/auth.constants';
import type { UserSort } from '../dto/admin-users.dto';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { REPUTATION_POLICY } from '../../reputation/util/reputation-parameters.policy';

export interface UserFilter {
  q?: string;
  role?: UserRole;
  status?: UserStatus;
  sort: UserSort;
}

const SORT_COLUMNS: Record<UserSort, [string, 'ASC' | 'DESC']> = {
  newest: ['user.createdAt', 'DESC'],
  oldest: ['user.createdAt', 'ASC'],
  name: ['user.fullName', 'ASC'],
  reputation_asc: ['user.reputationPoint', 'ASC'],
  reputation_desc: ['user.reputationPoint', 'DESC'],
};

@Injectable()
export class AdminUserRepository {
  constructor(
    @InjectRepository(User) private readonly repository: Repository<User>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly parameters: SystemParametersService,
  ) {}

  private withKeyword(
    qb: ReturnType<Repository<User>['createQueryBuilder']>,
    q?: string,
  ) {
    const keyword = q?.trim();
    if (!keyword) return qb;
    return qb.andWhere(
      new Brackets((w) =>
        w
          .where('user.email ILIKE :kw', { kw: `%${keyword}%` })
          .orWhere('user.fullName ILIKE :kw')
          .orWhere('user.phoneNumber ILIKE :kw')
          .orWhere('user.userIdNumber ILIKE :kw'),
      ),
    );
  }

  findPage(
    filter: UserFilter,
    page: number,
    limit: number,
  ): Promise<[User[], number]> {
    const qb = this.repository
      .createQueryBuilder('user')
      .where('user.isDelete = false');
    this.withKeyword(qb, filter.q);
    if (filter.role) qb.andWhere('user.role = :role', { role: filter.role });
    if (filter.status)
      qb.andWhere('user.status = :status', { status: filter.status });
    const [column, direction] = SORT_COLUMNS[filter.sort];
    return qb
      .orderBy(column, direction, 'NULLS LAST')
      .addOrderBy('user.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
  }

  search(q: string, limit: number): Promise<User[]> {
    const qb = this.repository
      .createQueryBuilder('user')
      .where('user.isDelete = false')
      .andWhere('user.status = :active', { active: UserStatus.ACTIVE });
    this.withKeyword(qb, q);
    return qb.orderBy('user.fullName', 'ASC').take(limit).getMany();
  }

  findById(id: number): Promise<User | null> {
    return this.repository.findOne({ where: { id, isDelete: false } });
  }

  /** Bỏ trống ids = mọi bảo vệ đang hoạt động */
  findActiveGuards(ids?: number[]): Promise<User[]> {
    return this.repository.find({
      where: {
        role: UserRole.SECURITY,
        status: UserStatus.ACTIVE,
        isDelete: false,
        ...(ids?.length ? { id: In(ids) } : {}),
      },
      order: { fullName: 'ASC', id: 'ASC' },
    });
  }

  existsByEmail(email: string): Promise<boolean> {
    return this.repository
      .createQueryBuilder('user')
      .where('LOWER(user.email) = LOWER(:email)', { email })
      .getExists();
  }

  existsByIdNumber(userIdNumber: string, exceptId?: number): Promise<boolean> {
    const qb = this.repository
      .createQueryBuilder('user')
      .where('user.userIdNumber = :userIdNumber', { userIdNumber });
    if (exceptId !== undefined)
      qb.andWhere('user.id <> :exceptId', { exceptId });
    return qb.getExists();
  }

  save(user: User): Promise<User> {
    return this.repository.save(user);
  }

  // Gom số liệu phụ của trang chi tiết trong 1 lượt - các bảng thuộc module khác nên đọc bằng SQL
  async detailExtras(userId: number) {
    const policy = await this.parameters.readPolicy(REPUTATION_POLICY);
    const [row] = await this.dataSource.query<
      {
        walletBalance: string | null;
        totalSessions: number;
        inLot: boolean;
        violations30d: number;
        transactions: number;
      }[]
    >(
      `SELECT
         (SELECT balance::text FROM wallets WHERE user_id = $1) AS "walletBalance",
         (SELECT COUNT(*)::int FROM parking_sessions WHERE user_id = $1) AS "totalSessions",
         EXISTS (SELECT 1 FROM parking_sessions WHERE user_id = $1 AND status = 'checked_in') AS "inLot",
         (SELECT COUNT(*)::int FROM reputation_events WHERE user_id = $1
            AND event_type::text LIKE 'VIOLATION_%' AND occurred_at >= now() - ($2::int * interval '1 day')) AS "violations30d",
         (SELECT COUNT(*)::int FROM transactions t JOIN wallets w ON w.id = t.wallet_id WHERE w.user_id = $1) AS "transactions"`,
      [userId, policy.adminViolationWindowDays],
    );
    const vehicles = await this.dataSource.query<
      {
        id: number;
        plate: string;
        vehicleType: string | null;
        brandName: string | null;
        isDefault: boolean;
      }[]
    >(
      `SELECT id, plate, vehicle_type AS "vehicleType", brand_name AS "brandName", is_default AS "isDefault"
         FROM vehicles WHERE user_id = $1 AND is_delete = false ORDER BY is_default DESC, id`,
      [userId],
    );
    const rfidCards = await this.dataSource.query<
      { cardUid: string; isActive: boolean; assignedAt: Date }[]
    >(
      `SELECT card_uid AS "cardUid", is_active AS "isActive", updated_at AS "assignedAt"
         FROM rfid_cards WHERE user_id = $1 ORDER BY is_active DESC, updated_at DESC`,
      [userId],
    );
    const recentReputation = await this.dataSource.query<
      {
        id: string;
        eventType: string;
        impactPoints: number;
        pointsAfter: number;
        occurredAt: Date;
      }[]
    >(
      `SELECT id, event_type AS "eventType", impact_points AS "impactPoints",
              points_after AS "pointsAfter", occurred_at AS "occurredAt"
         FROM reputation_events WHERE user_id = $1 ORDER BY occurred_at DESC LIMIT 5`,
      [userId],
    );
    return {
      ...row,
      violationsWindowDays: policy.adminViolationWindowDays,
      vehicles,
      rfidCards,
      recentReputation,
    };
  }
}
