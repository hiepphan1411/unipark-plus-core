import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Not, Repository } from 'typeorm';
import { CameraConfig } from '../../vehicle-checkin/data-access/camera-config.entity';
import { MonitorZone } from './monitor-zone.entity';
import { ParkingArea } from './parking-area.entity';

// Nhà xe + vùng giám sát (cấu hình, ít đổi)
@Injectable()
export class ParkingConfigRepository {
  constructor(
    @InjectRepository(ParkingArea)
    private readonly areas: Repository<ParkingArea>,
    @InjectRepository(MonitorZone)
    private readonly zones: Repository<MonitorZone>,
    @InjectRepository(CameraConfig)
    private readonly cameras: Repository<CameraConfig>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  findAreas(): Promise<ParkingArea[]> {
    return this.areas.find({ order: { code: 'ASC' } });
  }

  findArea(id: string): Promise<ParkingArea | null> {
    return this.areas.findOne({ where: { id } });
  }

  areaCodeTaken(code: string, exceptId?: string): Promise<boolean> {
    return this.areas.exists({
      where: exceptId ? { code, id: Not(exceptId) } : { code },
    });
  }

  saveArea(area: ParkingArea): Promise<ParkingArea> {
    return this.areas.save(area);
  }

  async removeArea(area: ParkingArea): Promise<void> {
    await this.areas.remove(area);
  }

  countZonesOfArea(areaId: string): Promise<number> {
    return this.zones.count({ where: { areaId } });
  }

  async zoneCountsByArea(): Promise<Map<string, number>> {
    const rows = await this.dataSource.query<
      { areaId: string; count: number }[]
    >(
      `SELECT area_id AS "areaId", COUNT(*)::int AS "count"
         FROM parking_monitor_zones GROUP BY area_id`,
    );
    return new Map(rows.map((r) => [r.areaId, r.count]));
  }

  findZones(areaId?: string): Promise<MonitorZone[]> {
    return this.zones.find({
      where: areaId ? { areaId } : {},
      relations: { camera: true, area: true },
      order: { code: 'ASC' },
    });
  }

  findZone(id: string): Promise<MonitorZone | null> {
    return this.zones.findOne({
      where: { id },
      relations: { camera: true, area: true },
    });
  }

  // Vùng đang chạy giám sát: bật, đã hiệu chỉnh, nhà xe đang bật
  async findMonitoredZones(): Promise<MonitorZone[]> {
    const zones = await this.zones.find({
      where: { isActive: true },
      relations: { camera: true, area: true },
    });
    return zones.filter(
      (z) => z.imageQuad !== null && z.area?.isActive !== false && z.camera,
    );
  }

  async findReferenceImage(zoneId: string): Promise<string | null> {
    const row = await this.zones
      .createQueryBuilder('z')
      .select('z.id')
      .addSelect('z.referenceImage')
      .where('z.id = :zoneId', { zoneId })
      .getOne();
    return row?.referenceImage ?? null;
  }

  async saveReferenceImage(zoneId: string, image: string): Promise<void> {
    await this.zones.update(
      { id: zoneId },
      { referenceImage: image, referenceCapturedAt: new Date() },
    );
  }

  zoneCodeTaken(
    areaId: string,
    code: string,
    exceptId?: string,
  ): Promise<boolean> {
    return this.zones.exists({
      where: exceptId ? { areaId, code, id: Not(exceptId) } : { areaId, code },
    });
  }

  cameraTaken(cameraId: string, exceptZoneId?: string): Promise<boolean> {
    return this.zones.exists({
      where: exceptZoneId ? { cameraId, id: Not(exceptZoneId) } : { cameraId },
    });
  }

  saveZone(zone: MonitorZone): Promise<MonitorZone> {
    return this.zones.save(zone);
  }

  async updateZoneDrift(
    zoneId: string,
    shiftPx: number | null,
    suggestedQuad: [number, number][] | null,
  ): Promise<void> {
    await this.zones.update(
      { id: zoneId },
      { driftShiftPx: shiftPx, driftSuggestedQuad: suggestedQuad },
    );
  }

  async removeZone(zone: MonitorZone): Promise<void> {
    await this.zones.remove(zone);
  }

  findCamera(id: string): Promise<CameraConfig | null> {
    return this.cameras.findOne({ where: { id } });
  }
}
