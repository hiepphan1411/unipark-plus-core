import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';

export const DEFAULT_PLATE_IMAGE_RETENTION_DAYS = 30;
export const DEFAULT_WALK_IN_PLATE_RETENTION_DAYS = 365;

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class PlateDataCleanupCron {
  private readonly logger = new Logger(PlateDataCleanupCron.name);

  constructor(
    private readonly repository: VehicleCheckinRepository,
    private readonly configService: ConfigService,
  ) {}

  get imageRetentionDays(): number {
    return (
      this.configService.get<number>('PLATE_IMAGE_RETENTION_DAYS') ??
      DEFAULT_PLATE_IMAGE_RETENTION_DAYS
    );
  }

  get walkInPlateRetentionDays(): number {
    return (
      this.configService.get<number>('WALK_IN_PLATE_RETENTION_DAYS') ??
      DEFAULT_WALK_IN_PLATE_RETENTION_DAYS
    );
  }

  @Cron('45 3 * * *', {
    name: 'plate-data-cleanup',
    timeZone: 'Asia/Ho_Chi_Minh',
  })
  async handleCleanup(now: Date = new Date()): Promise<void> {
    const imageDays = this.imageRetentionDays;
    const plateDays = this.walkInPlateRetentionDays;
    try {
      const { images, plates } = await this.repository.purgePlateData(
        new Date(now.getTime() - imageDays * DAY_MS),
        new Date(now.getTime() - plateDays * DAY_MS),
      );
      this.logger.log(
        `Đã xoá ảnh biển số của ${images} phiên cũ hơn ${imageDays} ngày, che biển số của ${plates} phiên khách vãng lai cũ hơn ${plateDays} ngày`,
      );
    } catch (error) {
      this.logger.error(
        `Dọn dữ liệu biển số thất bại: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
