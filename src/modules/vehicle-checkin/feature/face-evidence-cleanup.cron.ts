import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';

export const DEFAULT_FACE_EVIDENCE_RETENTION_DAYS = 30;

@Injectable()
export class FaceEvidenceCleanupCron {
  private readonly logger = new Logger(FaceEvidenceCleanupCron.name);

  constructor(
    private readonly repository: VehicleCheckinRepository,
    private readonly configService: ConfigService,
  ) {}

  get retentionDays(): number {
    return (
      this.configService.get<number>('FACE_EVIDENCE_RETENTION_DAYS') ??
      DEFAULT_FACE_EVIDENCE_RETENTION_DAYS
    );
  }

  @Cron('30 3 * * *', {
    name: 'face-evidence-cleanup',
    timeZone: 'Asia/Ho_Chi_Minh',
  })
  async handleCleanup(now: Date = new Date()): Promise<void> {
    const days = this.retentionDays;
    const before = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    try {
      const { embeddings, images } =
        await this.repository.purgeFaceData(before);
      this.logger.log(
        `Đã xoá vector khuôn mặt của ${embeddings} phiên đã đóng và ảnh khuôn mặt của ${images} phiên cũ hơn ${days} ngày`,
      );
    } catch (error) {
      this.logger.error(
        `Dọn dữ liệu khuôn mặt thất bại: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
