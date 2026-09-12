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

  // TODO: implement append-only reputation ledger writes and score aggregation
}
