import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { SystemHealthService } from './system-health.service';

@Injectable()
export class SystemHealthCron {
  private readonly logger = new Logger(SystemHealthCron.name);
  private running = false;

  constructor(private readonly healthService: SystemHealthService) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: 'system-health-check' })
  async handleCheck(): Promise<void> {
    // Một lượt kiểm tra chậm (AI timeout) không được chồng lên lượt kế tiếp
    if (this.running) return;
    this.running = true;
    try {
      await this.healthService.check(true);
    } catch (error) {
      this.logger.error(
        `Kiểm tra sức khoẻ hệ thống lỗi: ${(error as Error).message}`,
      );
    } finally {
      this.running = false;
    }
  }
}
