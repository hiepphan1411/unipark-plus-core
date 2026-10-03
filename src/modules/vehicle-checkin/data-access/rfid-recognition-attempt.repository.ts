import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../../../database/redis.module';

// Sau khoảng thời gian này coi như 1 lượt khách mới - tránh cộng dồn lượt quét của những
// khách khác nhau lỡ dùng lại cùng UID thẻ (thẻ dùng chung) cách nhau quá lâu.
const FAILURE_WINDOW_SECONDS = 300;

export type RfidAttemptDirection = 'entry' | 'exit';

// Đếm số lần AI liên tiếp không đọc được biển số cho cùng 1 thẻ RFID, sống trong Redis (dữ
// liệu ngắn hạn, tự hết hạn nếu khách bỏ đi) - theo đúng pattern LoginSessionRepository. Tham
// số direction tách riêng bộ đếm/ảnh cache của chiều vào và chiều ra cho cùng 1 cardUid (vd
// khách quẹt thẻ vào rồi ra trong cùng phiên không bị lẫn cache của nhau).
@Injectable()
export class RfidRecognitionAttemptRepository {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  private countKey(cardUid: string, direction: RfidAttemptDirection): string {
    return `rfid-recognition-fail:${direction}:${cardUid}:count`;
  }

  private imageKey(cardUid: string, direction: RfidAttemptDirection): string {
    return `rfid-recognition-fail:${direction}:${cardUid}:image`;
  }

  private exitScanImageKey(scanId: string): string {
    return `gate-exit-emergency-scan:${scanId}:image`;
  }

  async registerFailure(
    cardUid: string,
    lastImage: string | null,
    direction: RfidAttemptDirection = 'entry',
  ): Promise<number> {
    const count = await this.redis.incr(this.countKey(cardUid, direction));
    await this.redis.expire(
      this.countKey(cardUid, direction),
      FAILURE_WINDOW_SECONDS,
    );
    if (lastImage) {
      await this.redis.set(
        this.imageKey(cardUid, direction),
        lastImage,
        'EX',
        FAILURE_WINDOW_SECONDS,
      );
    }
    return count;
  }

  getLastImage(
    cardUid: string,
    direction: RfidAttemptDirection = 'entry',
  ): Promise<string | null> {
    return this.redis.get(this.imageKey(cardUid, direction));
  }

  async clear(
    cardUid: string,
    direction: RfidAttemptDirection = 'entry',
  ): Promise<void> {
    await this.redis.del(
      this.countKey(cardUid, direction),
      this.imageKey(cardUid, direction),
    );
  }

  async cacheExitScanImage(scanId: string, image: string): Promise<void> {
    await this.redis.set(
      this.exitScanImageKey(scanId),
      image,
      'EX',
      FAILURE_WINDOW_SECONDS,
    );
  }

  getExitScanImage(scanId: string): Promise<string | null> {
    return this.redis.get(this.exitScanImageKey(scanId));
  }

  async clearExitScanImage(scanId: string): Promise<void> {
    await this.redis.del(this.exitScanImageKey(scanId));
  }
}
