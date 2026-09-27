import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Not, Repository } from 'typeorm';
import { CameraConfig } from '../../vehicle-checkin/data-access/camera-config.entity';

@Injectable()
export class AdminCameraRepository {
  constructor(
    @InjectRepository(CameraConfig)
    private readonly repository: Repository<CameraConfig>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  findAll(): Promise<CameraConfig[]> {
    return this.repository.find({ order: { type: 'ASC', cameraCode: 'ASC' } });
  }

  findById(id: string): Promise<CameraConfig | null> {
    return this.repository.findOne({ where: { id } });
  }

  codeTaken(cameraCode: string, exceptId?: string): Promise<boolean> {
    return this.repository.exists({
      where: exceptId ? { cameraCode, id: Not(exceptId) } : { cameraCode },
    });
  }

  save(camera: CameraConfig): Promise<CameraConfig> {
    return this.repository.save(camera);
  }

  async remove(camera: CameraConfig): Promise<void> {
    await this.repository.remove(camera);
  }

  async violationCounts(): Promise<Map<string, number>> {
    const rows = await this.dataSource.query<
      { cameraId: string; count: number }[]
    >(
      `SELECT camera_id AS "cameraId", COUNT(*)::int AS "count"
         FROM reputation_events WHERE camera_id IS NOT NULL GROUP BY camera_id`,
    );
    return new Map(rows.map((row) => [row.cameraId, row.count]));
  }
}
