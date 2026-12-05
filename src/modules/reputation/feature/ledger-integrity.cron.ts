import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ReputationEventRepository } from '../data-access/reputation-event.repository';

@Injectable()
export class LedgerIntegrityCron {
  private readonly logger = new Logger(LedgerIntegrityCron.name);

  constructor(private readonly eventRepository: ReputationEventRepository) {}

  @Cron('0 4 * * *', {
    name: 'reputation-ledger-integrity',
    timeZone: 'Asia/Ho_Chi_Minh',
  })
  async handleVerify(): Promise<boolean> {
    try {
      const result = await this.eventRepository.verifyChain();
      if (result.ok) {
        this.logger.log(
          `Sổ uy tín toàn vẹn: ${result.checked} sự kiện, đầu chuỗi #${result.headSeq ?? 0} ${result.headHash ?? '-'}, ${result.unchainedCount} sự kiện ngoài chuỗi`,
        );
      } else {
        this.logger.error(
          `SỔ UY TÍN BỊ CAN THIỆP tại sự kiện ${result.brokenAt?.id} (chain_seq ${result.brokenAt?.chainSeq}): ${result.brokenAt?.reason}`,
        );
      }
      return result.ok;
    } catch (error) {
      this.logger.error(
        `Kiểm tra chuỗi băm thất bại: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
