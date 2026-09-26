import { Injectable, Logger } from '@nestjs/common';
import { SystemLogRepository } from '../../data-access/system-log.repository';
import { SystemLogEntity } from '../../data-access/system-log.entity';

export type SystemLogLevel = 'INFO' | 'WARN' | 'ERROR';

export interface RecordSystemLogParams {
  level?: SystemLogLevel;
  context: string;
  message: string;
  userId?: number | null;
  ipAddress?: string | null;
}

@Injectable()
export class SystemService {
  private readonly logger = new Logger(SystemService.name);

  constructor(private readonly systemLogRepository: SystemLogRepository) {}

  async getLogs() {
    const logs = await this.systemLogRepository.findAll();
    return logs.map((log) => ({
      id: log.id,
      time: log.timestamp,
      level: log.level.toLowerCase(),
      context: log.context,
      message: log.message,
      userId: log.userId ?? null,
    }));
  }

  // Module khác gọi để ghi nhật ký "ai làm gì lúc nào" - không throw để không chặn nghiệp vụ chính
  async record(params: RecordSystemLogParams): Promise<void> {
    const log = Object.assign(new SystemLogEntity(), {
      level: params.level ?? 'INFO',
      context: params.context,
      message: params.message,
      userId: params.userId ?? null,
      ipAddress: params.ipAddress ?? null,
    });
    try {
      await this.systemLogRepository.save(log);
    } catch (error) {
      this.logger.error(`Ghi system log thất bại: ${(error as Error).message}`);
    }
  }

  async getExportUrl() {
    return { url: '/exports/report-123.csv' };
  }
}
