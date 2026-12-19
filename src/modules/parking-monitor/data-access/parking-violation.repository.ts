import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  In,
  IsNull,
  LessThan,
  LessThanOrEqual,
  Not,
  Repository,
} from 'typeorm';
import { CheckinStatus } from '../../vehicle-checkin/util/vehicle-checkin.constants';
import type { OpenSessionCandidate } from '../util/identify.util';
import {
  OPEN_VIOLATION_STATUSES,
  ParkingViolationStatus,
} from '../util/parking-monitor.constants';
import { ParkingViolation } from './parking-violation.entity';

const IMAGE_COLUMNS = [
  'evidenceImage',
  'evidenceBirdseye',
  'finalImage',
  'plateImage',
] as const;

export interface ViolationListFilter {
  status?: ParkingViolationStatus;
  zoneId?: string;
  areaId?: string;
  from?: Date;
  to?: Date;
  page: number;
  limit: number;
}

export interface ViolationStatsRow {
  status: ParkingViolationStatus;
  count: number;
}

export interface ViolationHeatRow {
  zoneId: string;
  hour: number;
  count: number;
}

@Injectable()
export class ParkingViolationRepository {
  constructor(
    @InjectRepository(ParkingViolation)
    private readonly repository: Repository<ParkingViolation>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  create(data: Partial<ParkingViolation>): Promise<ParkingViolation> {
    return this.repository.save(this.repository.create(data));
  }

  save(violation: ParkingViolation): Promise<ParkingViolation> {
    return this.repository.save(violation);
  }

  async findById(
    id: string,
    withImages = false,
  ): Promise<ParkingViolation | null> {
    const qb = this.repository
      .createQueryBuilder('v')
      .leftJoinAndSelect('v.zone', 'zone')
      .leftJoinAndSelect('zone.area', 'area')
      .leftJoinAndSelect('v.user', 'user')
      .where('v.id = :id', { id });
    if (withImages) {
      for (const column of IMAGE_COLUMNS) qb.addSelect(`v.${column}`);
    }
    return qb.getOne();
  }

  async claimReview(id: string, reviewerId: number): Promise<boolean> {
    const result = await this.repository.update(
      {
        id,
        status: ParkingViolationStatus.PENDING_REVIEW,
        reviewedBy: IsNull(),
      },
      { reviewedBy: reviewerId },
    );
    return result.affected === 1;
  }

  async releaseReview(id: string): Promise<void> {
    await this.repository.update(
      { id, status: ParkingViolationStatus.PENDING_REVIEW },
      { reviewedBy: null },
    );
  }

  hasPenaltyForSession(sessionId: string, exceptId: string): Promise<boolean> {
    return this.repository.exists({
      where: {
        parkingSessionId: sessionId,
        status: ParkingViolationStatus.PENALIZED,
        id: Not(exceptId),
      },
    });
  }

  findOpenByZone(zoneId: string): Promise<ParkingViolation[]> {
    return this.repository.find({
      where: { zoneId, status: In([...OPEN_VIOLATION_STATUSES]) },
    });
  }

  findDueReminders(
    now: Date,
    beforeSeconds: number,
  ): Promise<ParkingViolation[]> {
    return this.repository.find({
      where: {
        status: ParkingViolationStatus.WARNED,
        remindedAt: IsNull(),
        deadlineAt: LessThanOrEqual(
          new Date(now.getTime() + beforeSeconds * 1000),
        ),
      },
      relations: { zone: { area: true } },
    });
  }

  findStaleOpen(cutoff: Date): Promise<ParkingViolation[]> {
    return this.repository.find({
      where: {
        status: In([...OPEN_VIOLATION_STATUSES]),
        deadlineAt: LessThan(cutoff),
      },
    });
  }

  countByUserSince(
    userId: number,
    status: ParkingViolationStatus,
    since: Date,
  ): Promise<number> {
    return this.repository
      .createQueryBuilder('v')
      .where('v.userId = :userId', { userId })
      .andWhere('v.status = :status', { status })
      .andWhere('v.detectedAt >= :since', { since })
      .getCount();
  }

  async list(
    filter: ViolationListFilter,
  ): Promise<[ParkingViolation[], number]> {
    const qb = this.repository
      .createQueryBuilder('v')
      .leftJoinAndSelect('v.zone', 'zone')
      .leftJoinAndSelect('zone.area', 'area')
      .leftJoinAndSelect('v.user', 'user')
      .orderBy('v.detectedAt', 'DESC')
      .skip((filter.page - 1) * filter.limit)
      .take(filter.limit);
    if (filter.status)
      qb.andWhere('v.status = :status', { status: filter.status });
    if (filter.zoneId)
      qb.andWhere('v.zoneId = :zoneId', { zoneId: filter.zoneId });
    if (filter.areaId)
      qb.andWhere('zone.areaId = :areaId', { areaId: filter.areaId });
    if (filter.from)
      qb.andWhere('v.detectedAt >= :from', { from: filter.from });
    if (filter.to) qb.andWhere('v.detectedAt <= :to', { to: filter.to });
    return qb.getManyAndCount();
  }

  async findMine(
    userId: number,
    page: number,
    limit: number,
  ): Promise<[ParkingViolation[], number]> {
    return this.repository.findAndCount({
      where: { userId },
      relations: { zone: { area: true } },
      order: { detectedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  findMineOpen(userId: number): Promise<ParkingViolation[]> {
    return this.repository.find({
      where: { userId, status: ParkingViolationStatus.WARNED },
      relations: { zone: { area: true } },
      order: { deadlineAt: 'ASC' },
    });
  }

  async statusCounts(from: Date, to: Date): Promise<ViolationStatsRow[]> {
    return this.dataSource.query<ViolationStatsRow[]>(
      `SELECT status, COUNT(*)::int AS count FROM parking_violations
        WHERE detected_at BETWEEN $1 AND $2 GROUP BY status`,
      [from, to],
    );
  }

  // Giờ tính theo múi giờ VN để heatmap khớp giờ học/giờ cao điểm thực tế
  async heatmap(from: Date, to: Date): Promise<ViolationHeatRow[]> {
    return this.dataSource.query<ViolationHeatRow[]>(
      `SELECT zone_id AS "zoneId",
              EXTRACT(HOUR FROM detected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::int AS hour,
              COUNT(*)::int AS count
         FROM parking_violations
        WHERE detected_at BETWEEN $1 AND $2
        GROUP BY zone_id, hour`,
      [from, to],
    );
  }

  /** Tập đóng để so biển số: các xe đang trong bãi (phiên chưa ra). */
  async findOpenSessions(): Promise<OpenSessionCandidate[]> {
    const rows = await this.dataSource.query<
      {
        sessionId: string;
        vehicleId: number;
        userId: number | null;
        plate: string;
        entryTime: Date;
      }[]
    >(
      `SELECT ps.id AS "sessionId", ps.vehicle_id AS "vehicleId", ps.user_id AS "userId",
              COALESCE(v.plate, ps.entry_plate) AS plate, ps.entry_time AS "entryTime"
         FROM parking_sessions ps
         LEFT JOIN vehicles v ON v.id = ps.vehicle_id
        WHERE ps.exit_time IS NULL AND ps.status = $1`,
      [CheckinStatus.CHECKED_IN],
    );
    return rows.map((r) => ({ ...r, entryTime: new Date(r.entryTime) }));
  }

  async findSession(sessionId: string): Promise<OpenSessionCandidate | null> {
    const rows = await this.dataSource.query<OpenSessionCandidate[]>(
      `SELECT ps.id AS "sessionId", ps.vehicle_id AS "vehicleId", ps.user_id AS "userId",
              COALESCE(v.plate, ps.entry_plate) AS plate, ps.entry_time AS "entryTime"
         FROM parking_sessions ps
         LEFT JOIN vehicles v ON v.id = ps.vehicle_id
        WHERE ps.id = $1`,
      [sessionId],
    );
    return rows[0] ?? null;
  }

  async userExists(userId: number): Promise<boolean> {
    const rows = await this.dataSource.query<{ id: number }[]>(
      `SELECT id FROM users WHERE id = $1 AND is_delete = false`,
      [userId],
    );
    return rows.length > 0;
  }
}
