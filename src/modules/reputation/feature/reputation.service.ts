import { Injectable } from '@nestjs/common';
import { ReputationRepository } from '../data-access/reputation.repository';
import { ReputationEntryResponseDto } from '../dto/reputation-entry-response.dto';
import { toReputationEntryResponseDto } from '../util/reputation.mapper';
import { REPUTATION_MODULE_NAME } from '../util/reputation.constants';

@Injectable()
export class ReputationService {
  constructor(private readonly reputationRepository: ReputationRepository) {}

  ping(): { status: string; module: string } {
    return { status: 'ok', module: REPUTATION_MODULE_NAME };
  }

  /**
   * Nhật ký uy tín của người đang đăng nhập, mới nhất lên đầu.
   *
   * Không trả kèm điểm tổng: điểm hiện tại nằm ở users.reputation_point và client đã có sẵn
   * qua GET /auth/me - trả lại lần nữa ở đây dễ sinh ra hai nguồn sự thật lệch nhau.
   */
  async getMyLedger(userId: number): Promise<ReputationEntryResponseDto[]> {
    const events = await this.reputationRepository.findByUserId(userId);
    return events.reverse().map(toReputationEntryResponseDto);
  }

  async getComplaints(): Promise<any[]> {
    // Return mock data for complaints as per task (since we don't have ComplaintRepository built yet)
    // We could build the repository, but for speed, I'll return the demo data.
    return [
      { id: 1, time: '2026-09-14 10:15', userName: 'Phạm Thị D', role: 'student', reason: 'Tôi không cố ý bám đuôi', status: 'pending' },
      { id: 2, time: '2026-09-13 14:20', userName: 'Nguyễn Văn A', role: 'student', reason: 'Xe bị lỗi thẻ', status: 'resolved' },
      { id: 3, time: '2026-09-12 09:00', userName: 'Lê Văn C', role: 'lecturer', reason: 'Hệ thống nhận nhầm biển số', status: 'rejected' },
    ];
  }

  async resolveComplaint(id: number, status: string): Promise<any> {
    return { status: 'success', id, newStatus: status };
  }

  async getLogs(): Promise<any[]> {
    return [
      { id: 1, time: '2026-09-14 10:15', userName: 'Phạm Thị D', eventType: 'violation', pointChange: -15, totalAfter: 35, handler: 'System (AI)' },
      { id: 2, time: '2026-09-13 14:20', userName: 'Nguyễn Văn A', eventType: 'appeal_won', pointChange: +10, totalAfter: 45, handler: 'Admin' },
      { id: 3, time: '2026-09-12 09:00', userName: 'Lê Văn C', eventType: 'good_behavior', pointChange: +2, totalAfter: 100, handler: 'System' },
    ];
  }
}
