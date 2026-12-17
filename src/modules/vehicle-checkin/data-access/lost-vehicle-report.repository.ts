import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { LostVehicleReport } from './lost-vehicle-report.entity';
import { LostVehicleReportEvent } from './lost-vehicle-report-event.entity';
import {
  LostVehicleEventAction,
  OPEN_LOST_REPORT_STATUSES,
} from '../util/lost-vehicle.constants';

const CODE_LOCK_KEY = 7201526003;

export interface NewLostEvent {
  action: LostVehicleEventAction;
  actorUserId: number | null;
  actorName: string | null;
  note?: string | null;
}

@Injectable()
export class LostVehicleReportRepository {
  constructor(
    @InjectRepository(LostVehicleReport)
    private readonly reports: Repository<LostVehicleReport>,
    @InjectRepository(LostVehicleReportEvent)
    private readonly events: Repository<LostVehicleReportEvent>,
    private readonly dataSource: DataSource,
  ) {}

  /** Tạo vụ + các sự kiện đầu tiên trong một transaction; mã BM-xxxx tăng dần, khoá để không trùng. */
  create(
    data: Omit<LostVehicleReport, 'id' | 'code' | 'createdAt' | 'updatedAt'>,
    firstEvents: NewLostEvent[],
  ): Promise<LostVehicleReport> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock($1)', [CODE_LOCK_KEY]);
      const total = await manager.count(LostVehicleReport);
      const code = `BM-${String(total + 1).padStart(4, '0')}`;
      const saved = await manager.save(
        manager.create(LostVehicleReport, { ...data, code }),
      );
      await this.insertEvents(manager, saved.id, firstEvents);
      return saved;
    });
  }

  /** Đổi trạng thái/giữ xe và ghi sự kiện cùng lúc - dòng thời gian luôn khớp trạng thái. */
  update(
    report: LostVehicleReport,
    changes: Partial<LostVehicleReport>,
    newEvents: NewLostEvent[],
  ): Promise<LostVehicleReport> {
    return this.dataSource.transaction(async (manager) => {
      Object.assign(report, changes);
      const saved = await manager.save(report);
      await this.insertEvents(manager, report.id, newEvents);
      return saved;
    });
  }

  addEvent(reportId: string, event: NewLostEvent): Promise<void> {
    return this.insertEvents(this.dataSource.manager, reportId, [event]);
  }

  private async insertEvents(
    manager: EntityManager,
    reportId: string,
    events: NewLostEvent[],
  ): Promise<void> {
    if (events.length === 0) return;
    await manager.insert(
      LostVehicleReportEvent,
      events.map((event) => ({
        reportId,
        action: event.action,
        actorUserId: event.actorUserId,
        actorName: event.actorName,
        note: event.note ?? null,
      })),
    );
  }

  findById(id: string): Promise<LostVehicleReport | null> {
    return this.reports.findOne({ where: { id } });
  }

  findOpenByVehicle(vehicleId: number): Promise<LostVehicleReport | null> {
    return this.reports.findOne({
      where: { vehicleId, status: In([...OPEN_LOST_REPORT_STATUSES]) },
    });
  }

  /** Gọi ở mọi lượt ra - truy vấn theo index (session_id, hold_active). */
  findActiveHold(sessionId: string): Promise<LostVehicleReport | null> {
    return this.reports.findOne({
      where: {
        sessionId,
        holdActive: true,
        status: In([...OPEN_LOST_REPORT_STATUSES]),
      },
    });
  }

  list(status?: string): Promise<LostVehicleReport[]> {
    return this.reports.find({
      where: status ? { status } : {},
      order: { createdAt: 'DESC' },
      take: 200,
    });
  }

  listByReporterOrOwner(userId: number): Promise<LostVehicleReport[]> {
    return this.reports.find({
      where: [{ reporterUserId: userId }, { ownerUserId: userId }],
      order: { createdAt: 'DESC' },
      take: 50,
    });
  }

  findEvents(reportIds: readonly string[]): Promise<LostVehicleReportEvent[]> {
    if (reportIds.length === 0) return Promise.resolve([]);
    return this.events.find({
      where: { reportId: In([...reportIds]) },
      order: { id: 'ASC' },
    });
  }

  countOpen(): Promise<number> {
    return this.reports.count({
      where: { status: In([...OPEN_LOST_REPORT_STATUSES]) },
    });
  }
}
