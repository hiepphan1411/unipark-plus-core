import { Injectable } from '@nestjs/common';
import { SystemLogRepository } from '../../data-access/system-log.repository';

@Injectable()
export class SystemService {
  constructor(private readonly systemLogRepository: SystemLogRepository) {}

  async getLogs() {
    const logs = await this.systemLogRepository.findAll();
    // Return mock data for now, since we haven't implemented log pushing everywhere yet.
    return [
      { id: 1, time: '2026-09-14 10:00:00', level: 'info', context: 'Auth', message: 'Admin đăng nhập' },
      { id: 2, time: '2026-09-14 10:05:00', level: 'warn', context: 'Security', message: 'Cổng 1 không phản hồi' },
      { id: 3, time: '2026-09-14 10:10:00', level: 'error', context: 'Database', message: 'Kết nối DB bị gián đoạn' },
    ];
  }

  async getExportUrl() {
    return { url: '/exports/report-123.csv' };
  }
}
